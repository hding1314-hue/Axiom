"""Run the actual compiled CLI through the official MCP stdio client."""
import asyncio
import math
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = Path(__file__).resolve().parents[1]
CASES = {
    "box": dict(width=40, depth=24, height=12),
    "frustum": dict(base_x=3, base_y=4, top_x=1, top_y=2, height=4),
    "cylinder": dict(radius=10, height=8),
    "pipe": dict(outer_radius=12, inner_radius=9, height=30),
    "cone": dict(base_radius=3, top_radius=0, height=4),
    "sphere": dict(radius=3),
    "torus": dict(major_radius=8, minor_radius=2),
    "revolve": dict(profile=[[8,-12],[10,0],[6,12]]),
}


async def exercise(folder):
    params = StdioServerParameters(command=sys.executable,
        args=[str(ROOT / "tools/sculta_mcp.py"), "--output-dir", str(folder)])
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        tools = (await client.list_tools()).tools
        assert {"sculta_"+k for k in CASES} <= {tool.name for tool in tools}
        assert "sculta_inspect" in {tool.name for tool in tools}

        async def inspect(name, **kwargs):
            reply = await client.call_tool("sculta_inspect", dict(filename=name, **kwargs))
            assert not reply.isError, reply.content
            return reply.structuredContent

        seen = set()
        for key, args in CASES.items():
            for fmt in ["obj", "stl"]:
                reply = await client.call_tool("sculta_"+key, dict(args, format=fmt))
                assert not reply.isError, reply.content
                meta = reply.structuredContent
                path = Path(meta["path"])
                assert path.parent == folder and path not in seen
                seen.add(path)
                data = path.read_bytes()
                assert len(data) == meta["bytes"]
                if key == "box":
                    assert meta["dimensions_xyz"] == [40,24,12]
                    report = await inspect(path.name, expected_xyz=[40,24,12])
                    assert report["solid_check_passed"] and report["dimensions_match"]
                    assert math.isclose(report["volume"], 11520)
                    assert math.isclose(report["surface_area"], 3456)
                    off = await inspect(path.name, expected_xyz=[40,24,12.25], tolerance=0.1)
                    assert not off["dimensions_match"] and off["deviation_xyz"] == [0,0,-0.25]
                if fmt == "obj":
                    assert data.startswith(b"v ") and data.count(b"\nf ") == meta["faces"]
                else:
                    count, = struct.unpack_from("<I", data, 80)
                    assert count == meta["triangles"] and len(data)==84+50*count
        duplicate = await client.call_tool("sculta_box", CASES["box"])
        assert Path(duplicate.structuredContent["path"]) not in seen
        for key, changes in [("box", {"width":-1}), ("pipe", {"inner_radius":14}),
                             ("sphere", {"format":"../bad"}), ("revolve", {"profile":[[1,1],[2,0]]})]:
            bad = await client.call_tool("sculta_"+key, dict(CASES[key], **changes))
            assert bad.isError
        assert len(list(folder.iterdir())) == 17
        print("8 MCP tools, 16 exports, unique paths and 4 invalid inputs passed")
        flange = [
            dict(op="base", shape="cylinder", dimensions=[40,8]),
            dict(op="union", shape="cylinder", dimensions=[18,12], translate=[0,0,9]),
            dict(op="difference", shape="cylinder", dimensions=[8,24], translate=[0,0,5]),
            dict(op="difference", shape="cylinder", dimensions=[3,12], translate=[30,0,0], copies=6),
        ]
        async def compose(steps, fmt="obj"):
            reply = await client.call_tool("sculta_compose", dict(steps=steps,format=fmt))
            assert not reply.isError, reply.content
            return reply.structuredContent

        meta = await compose(flange)
        area = 32*math.sin(math.tau/64)
        expected = area*(40**2*8 + 18**2*11 - 8**2*19 - 6*3**2*8)
        assert math.isclose(meta["volume"],expected,rel_tol=1e-8)
        source = Path(meta["path"])
        original = source.read_bytes()
        base = dict(op="base",shape="model",filename=source.name)
        clipped = await compose([base,dict(op="intersection",shape="box",dimensions=[100,100,6])],"stl")
        assert math.isclose(clipped["volume"],area*6*(40**2-8**2-6*9),rel_tol=1e-8)
        scaled = await compose([dict(base,filename=Path(clipped["path"]).name,
                                     scale=[1,1,2],rotate_deg=[90,0,0])])
        assert math.isclose(scaled["volume"],clipped["volume"]*2,rel_tol=1e-5)
        report = await inspect(source.name)
        assert math.isclose(report["volume"], meta["volume"], rel_tol=1e-8)
        assert source.read_bytes()==original

        sample = folder / "sample.obj"
        prefix = "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nv 99 99 99\n"
        for faces, key, expected_count in [
            ("f 1 2 3", "boundary_edges", 3),
            ("f 1 2 3\nf 1 2 4", "winding_conflicts", 1),
            ("f 1 2 3\nf 1 2 4\nf 2 1 3", "nonmanifold_edges", 1),
            ("f 1 1 3", "degenerate_triangles", 1),
        ]:
            sample.write_text(prefix + faces)
            check = await inspect(sample.name)
            assert check[key] == expected_count and check["volume"] is None
            assert check["unused_vertices"] >= 1 and max(check["dimensions_xyz"]) == 1
        for name in ["../sample.obj", "model.txt"]:
            assert (await client.call_tool("sculta_inspect", dict(filename=name))).isError
        print("Mesh inspection, dimension tolerances and damaged mesh diagnostics passed")
        count = len(list(folder.iterdir()))
        for bad_steps in [[dict(base,filename="../bad.obj")], [flange[1]],
                          [flange[0],dict(flange[0],op="difference")]]:
            reply = await client.call_tool("sculta_compose",dict(steps=bad_steps))
            assert reply.isError
        assert len(list(folder.iterdir()))==count
        print("Flange volume, six holes, OBJ/STL edits and rejected operations passed")
        plate = dict(op="base",shape="box",dimensions=[60,40,6])
        def cut(shape, dimensions, **kw):
            return dict(op="difference",shape=shape,dimensions=dimensions,translate=[0,0,3],**kw)

        for feature, removed in [
            (cut("hole",[2,3],copies=3,pitch=[8,0,0]), 36*area),
            (cut("counterbore",[2,8,4,2]), (4*4+16*2)*area),
            (cut("countersink",[2,8,4,2]), (4*4+28*2/3)*area),
            (cut("slot",[14,4,2]), 2*(40+4*area)),
            (cut("outline",[1],contours=[[[-4,-4],[4,-4],[4,4],[-4,4]],
                                          [[-2,-2],[2,-2],[2,2],[-2,2]]]),48),
        ]:
            part = await compose([plate,feature])
            assert math.isclose(part["volume"],14400-removed,abs_tol=1e-6), feature
        plain = await compose([plate],"stl")
        stock = dict(base,filename=Path(plain["path"]).name)
        label = cut("text",[6,1],text="A08")
        engraved = await compose([stock,label])
        raised = await compose([stock,dict(label,op="union")])
        assert engraved["volume"] < 14400 < raised["volume"]
        assert math.isclose(raised["volume"]+engraved["volume"],28800,abs_tol=1e-5)
        assert raised["dimensions_xyz"] == [60,40,7]
        line = cut("stroke",[1],path=[[-6,0,0],[0,3,0],[6,0,0]],segments=24)
        groove = await compose([stock,line])
        assert 14370 < groove["volume"] < 14390
        for invalid in [cut("hole",[1,2],pitch=[1,0,0]),cut("counterbore",[3,2,2,1]),
                        dict(label,translate=[0,0,20]),dict(label,op="union",translate=[0,0,20]),
                        dict(line,path=[[0,0,0],[0,0,0]])]:
            assert (await client.call_tool("sculta_compose",dict(steps=[plate,invalid]))).isError
        print("Machining, linear arrays, engraving, embossing and ball strokes passed")
        from PIL import Image
        Image.new("L",(12,8),255).save(folder/"white.png")
        relief = await compose([dict(op="base",shape="heightmap",filename="white.png",
                                     dimensions=[30,20,2,1])])
        assert relief["dimensions_xyz"] == [30,20,3]
        assert math.isclose(relief["volume"],1800)
        Image.new("L",(8,8),0).save(folder/"black.jpg")
        dark = await compose([dict(op="base",shape="heightmap",filename="black.jpg",
                                   dimensions=[30,20,2,1])])
        assert math.isclose(dark["volume"],1200)
        for shape in ["round_box","chamfer_box"]:
            stock = await compose([dict(op="base",shape=shape,dimensions=[60,40,6,1])])
            assert stock["dimensions_xyz"] == [60,40,6]
            assert 14000 < stock["volume"] < 14400
        cylinder = dict(op="base",shape="cylinder",dimensions=[20,16])
        for op in ["difference","union"]:
            wrapped = await compose([cylinder,dict(op=op,shape="text",text="A8",
                                                   dimensions=[5,1],wrap_radius=20)])
            assert (wrapped["volume"] > 6400*area) == (op=="union")
            report = await client.call_tool("sculta_inspect",dict(filename=Path(wrapped["path"]).name))
            assert not report.isError and not report.structuredContent["issues"],report.content

        design = dict(steps=[plate,cut("hole",[2,7])],values={"thickness":6},bindings=[
            dict(step=0,field="dimensions",index=2,parameter="thickness"),
            dict(step=1,field="translate",index=2,parameter="thickness",factor=0.5),
            dict(step=1,field="dimensions",index=1,parameter="thickness",offset=1)])
        initial = await client.call_tool("sculta_parametric",dict(design=design))
        assert not initial.isError, initial.content
        recipe = initial.structuredContent["recipe"]
        original = (folder/recipe).read_bytes()
        changed = await client.call_tool("sculta_parametric",dict(design=recipe,changes={"thickness":10}))
        assert not changed.isError,changed.content
        assert math.isclose(changed.structuredContent["volume"],10*(60*40-4*area))
        assert (folder/recipe).read_bytes()==original and changed.structuredContent["recipe"]!=recipe
        for args in [dict(design=recipe,changes={"missing":9}),dict(design="../"+recipe),
                     dict(design=recipe,changes={"thickness":-2})]:
            assert (await client.call_tool("sculta_parametric",args)).isError
        print("Parameter rebuild, edge profiles, cylinder wrapping and raster relief passed")
        import base64
        from io import BytesIO
        assert {"sculta_repair", "sculta_simplify", "sculta_render"} <= {t.name for t in tools}

        async def invoke(tool, **kwargs):
            reply = await client.call_tool("sculta_"+tool, kwargs)
            assert not reply.isError, reply.content
            return reply

        broken = folder / "broken.obj"
        raw = prefix + "f 1 2 3\nf 1 2 4\nf 1 3 4\nf 1 2 4\nf 1 1 2\n"
        broken.write_text(raw)
        before = set(folder.iterdir())
        rejected = await client.call_tool("sculta_repair", dict(filename=broken.name))
        assert rejected.isError and set(folder.iterdir()) == before
        fixed = (await invoke("repair", filename=broken.name, fill_small_holes=True,
                              format="stl")).structuredContent
        assert fixed["added_patch_triangles"] == 1
        assert math.isclose(fixed["volume"], 1/6)
        assert (await inspect(Path(fixed["path"]).name))["solid_check_passed"]
        assert broken.read_text() == raw
        sphere = (await invoke("sphere", radius=5)).structuredContent
        sphere_name = Path(sphere["path"]).name
        reduced = (await invoke("simplify", filename=sphere_name, target_triangles=1500)).structuredContent
        assert 4 <= reduced["triangles"] < sphere["triangles"]
        assert reduced["relative_volume_change"] <= .02
        assert (await inspect(Path(reduced["path"]).name))["solid_check_passed"]
        before = set(folder.iterdir())
        rejected = await client.call_tool("sculta_simplify", dict(
            filename=sphere_name, target_triangles=100, max_volume_change=0))
        assert rejected.isError and set(folder.iterdir()) == before
        views = await invoke("render", filename=Path(reduced["path"]).name, view_size=192)
        png = base64.b64decode(views.content[1].data)
        assert views.content[1].mimeType == "image/png" and Path(views.content[0].text).read_bytes() == png
        image = Image.open(BytesIO(png))
        assert image.size == (384,384)
        for x in (96,288):
            for y in (96,288):
                assert image.getpixel((x,y)) != (15,34,46)
        distant = [dict(op="base",shape="box",dimensions=[1,1,1],translate=[1e9,0,0])]
        before = set(folder.iterdir())
        rejected = await client.call_tool("sculta_compose",dict(steps=distant,format="stl"))
        assert rejected.isError and "OBJ" in str(rejected.content)
        assert set(folder.iterdir()) == before
        assert (await compose(distant))["dimensions_xyz"] == [1,1,1]
        bad = folder / "nonfinite.obj"
        bad.write_text("v nan 0 0"+chr(10)+prefix+"f 1 2 3")
        assert (await client.call_tool("sculta_inspect",dict(filename=bad.name))).isError
        print("STL precision guard, OBJ fallback and invalid coordinates passed")
        print("Repair, volume-guarded simplification and MCP PNG feedback passed")
        # One MCP session with simultaneous inspection requests, including
        # a failed request, must not mix results or leave files behind.
        quad = folder/"negative.obj"
        quad.write_text("v 0 0 0\nv 2 0 0\nv 2 3 0\nv 0 3 0\nf -4/1 -3/2 -2/3 -1/4 # quad\n")
        signed = folder/"signed.stl"
        signed.write_bytes(bytes(80)+struct.pack("<I",2)+
            struct.pack("<12fH",0,0,1,0,0,0,2,0,0,2,3,0,0)+
            struct.pack("<12fH",0,0,1,-0.,0,0,2,3,-0.,0,3,0,0))
        invalid = folder/"truncated.stl"
        invalid.write_bytes(signed.read_bytes()[:-1])
        before = set(folder.iterdir())
        reports = await asyncio.gather(*(client.call_tool("sculta_inspect",dict(filename=f.name))
                                        for f in (quad,signed,invalid,source)*2))
        for i,reply in enumerate(reports):
            if i%4 == 2:
                assert reply.isError
            else:
                assert not reply.isError, reply.content
                info = reply.structuredContent
                if i%4 == 3:
                    assert info["solid_check_passed"]
                else:
                    assert (info["vertices"], info["triangles"], info["surface_area"]) == (4,2,6)
                    assert info["boundary_edges"] == 4 and info["winding_conflicts"] == 0
        assert before == set(folder.iterdir())
        print("Concurrent requests, signed zero, negative indices and truncated input passed")
        measured = await invoke("render", filename=Path(fixed["path"]).name,
                                expected_xyz=[1, 1, 1], view_size=128)
        assert measured.structuredContent["dimensions_match"]
        assert measured.structuredContent["solid_check_passed"]
        assert measured.content[1].mimeType == "image/png"
        assert measured.structuredContent == await inspect(Path(fixed["path"]).name, expected_xyz=[1,1,1])

        import numpy as np
        n = 500
        y, x = np.mgrid[:n+1, :n+1]
        coords = np.stack((x,y,np.sin(x/40)*10), axis=-1).reshape(-1,3)
        starts = np.arange(len(coords)).reshape(n+1,n+1)[:-1,:-1].reshape(-1,1)
        grid = np.vstack((starts+[0,1,n+1], starts+[1,n+2,n+1]))
        data = np.zeros(len(grid), dtype=[("n","<f4",3),("v","<f4",(3,3)),("a","<u2")])
        data["v"] = coords[grid]
        big = folder / "grid.stl"
        with big.open("wb") as stream:
            stream.write(bytes(80)+struct.pack("<I",len(grid)))
            data.tofile(stream)
        assert big.stat().st_size == 25000084
        preview = await invoke("render", filename=big.name, view_size=128, inspect=True)
        report = preview.structuredContent
        assert report["triangles"] == 500000 and report["boundary_edges"] == 2000
        assert report["volume"] is None and not report["solid_check_passed"]
        assert preview.content[1].mimeType == "image/png"
        with big.open("ab") as stream:
            stream.write(b"x")
        assert (await client.call_tool("sculta_render", dict(filename=big.name))).isError
        print("Combined measurements and 500k triangle STL preview passed")
        from xml.etree import ElementTree
        block = (await invoke("box", width=40, depth=24, height=12)).structuredContent
        block_name = Path(block["path"]).name
        for axis, plane, dims in [("x","yz",[24,12]), ("y","zx",[12,40]), ("z","xy",[40,24])]:
            cut = (await invoke("section", filename=block_name, axis=axis, offset=1)).structuredContent
            assert cut["dimensions_uv"] == dims and cut["plane_axes"] == plane
            assert cut["area"] == dims[0]*dims[1] and cut["perimeter"] == 2*sum(dims)
        tube = (await invoke("pipe", outer_radius=12, inner_radius=9, height=30,
                             segments=96, format="stl")).structuredContent
        tube_path = Path(tube["path"])
        raw_tube = tube_path.read_bytes()
        section = (await invoke("section", filename=tube_path.name)).structuredContent
        assert section["contours"] == 2
        assert math.isclose(section["area"], 48*math.sin(math.tau/96)*(12**2-9**2), rel_tol=1e-6)
        assert math.isclose(section["perimeter"], 192*math.sin(math.pi/96)*(12+9), rel_tol=1e-6)
        svg = ElementTree.parse(section["path"]).getroot()
        assert svg[0].get("fill-rule") == "evenodd" and svg[0].get("d").count("Z") == 2
        cad = (await invoke("section", filename=tube_path.name, format="dxf")).structuredContent
        pairs = Path(cad["path"]).read_text().splitlines()
        tags = list(zip(pairs[::2], pairs[1::2]))
        assert tags.count(("0","POLYLINE")) == tags.count(("0","SEQEND")) == 2
        assert tags.count(("70","1")) == 2 and tags[-1] == ("0","EOF")
        assert tube_path.read_bytes() == raw_tube
        before = set(folder.iterdir())
        for args in [dict(filename=block_name, offset=6), dict(filename=block_name, offset=-40),
                     dict(filename="../bad.stl"), dict(filename=block_name, axis="w")]:
            assert (await client.call_tool("sculta_section", args)).isError
        assert set(folder.iterdir()) == before
        print("XYZ sections, annular net area, inner perimeter, SVG and DXF passed")
        import csv
        base_part = dict(name="base", filename=block_name)
        def mounted(name, **kwargs):
            return dict(name=name, filename=block_name, mate_to="base", **kwargs)
        prior = Path(block["path"]).read_bytes()
        arrangement = await invoke("assemble", parts=[
            base_part, mounted("cap", placement="+z"), mounted("left", placement="-x", offset=[-2,0,0]),
            mounted("bottom", placement="-z", offset=[0,0,1])])
        report = arrangement.structuredContent
        pairs = {(p["first"],p["second"]):p for p in report["pairs"]}
        assert len(pairs)==6 and report["interferences"] == 1
        assert pairs["base","cap"]["status"] == "contact"
        assert pairs["base","left"]["status"] == "separate"
        assert math.isclose(pairs["base","bottom"]["overlap_volume"], 40*24)
        assert report["instances"][1]["translation"] == [0,0,12]
        assert Path(report["assembly"]).read_text().count("o ") == 4
        with Path(report["bom"]).open(encoding="utf-8-sig", newline="") as stream:
            assert list(csv.reader(stream))[1:] == [[block_name, "4", "base cap left bottom"]]
        assert Path(report["exploded"]).read_bytes() == base64.b64decode(arrangement.content[1].data)
        assert Image.open(BytesIO(base64.b64decode(arrangement.content[1].data))).size == (640,640)
        assert Path(block["path"]).read_bytes() == prior
        shaft = (await invoke("cylinder", radius=5, height=20)).structuredContent
        concentric = await invoke("assemble", parts=[
            dict(name="pipe", filename=tube_path.name),
            dict(name="shaft", filename=Path(shaft["path"]).name, mate_to="pipe")])
        assert concentric.structuredContent["pairs"][0]["status"] == "separate"
        near = await invoke("assemble", contact_tolerance=.01, parts=[
            base_part, mounted("top", placement="+z", rotate_deg=[90,0,0], offset=[0,0,.005])])
        assert near.structuredContent["pairs"][0]["status"] == "contact"
        before = set(folder.iterdir())
        for items in [[base_part,base_part], [mounted("bad"),base_part],
                      [base_part, dict(name="b",filename="../bad.obj")]]:
            assert (await client.call_tool("sculta_assemble",dict(parts=items))).isError
        assert set(folder.iterdir()) == before
        print("Assembly contact, clearance, interference, OBJ, BOM and exploded views passed")
        mechanical_cases = [
            ("gear", dict(teeth=24,module=2,width=8,bore=10)),
            ("fastener", dict(kind="bolt",diameter=8,length=30,outer=13)),
            ("fastener", dict(kind="nut",diameter=8,length=6,outer=13)),
            ("fastener", dict(kind="washer",diameter=8.4,length=1.6,outer=16,format="stl")),
            ("flange", dict(outer=80,bore=20,thickness=8,bolt_circle=60,hole_diameter=6,holes=6)),
            ("coupling", dict(outer=24,length=35,bore_a=10,bore_b=12)),
            ("spring", dict(mean_diameter=20,wire=2,pitch=5,turns=6)),
            ("bearing", dict(outer=32,bore=12,width=10,balls=8)),
        ]
        for tool, kwargs in mechanical_cases:
            print("Testing", tool, kwargs.get("kind",""), flush=True)
            result = (await invoke(tool, **kwargs)).structuredContent
            name = Path(result["path"]).name
            check = await inspect(name)
            assert check["solid_check_passed"] and check["volume"] > 0
            if tool == "gear":
                assert result["pitch_diameter"] == 48 and result["outside_diameter"] == 52
                assert math.isclose(check["dimensions_xyz"][0],52,abs_tol=1e-6)
            if tool == "flange":
                cut = (await invoke("section", filename=name, offset=0)).structuredContent
                assert cut["contours"] == 8 and len(result["hole_centers"]) == 6
            if tool == "spring":
                assert math.isclose(check["dimensions_xyz"][2],32)
        gearset = (await invoke("planetary",module=1,width=6,sun_bore=5,planet_bore=4)).structuredContent
        assert gearset["ring_teeth"] == 60 and gearset["nominal_ratio"] == 3.5
        assert len(gearset["models"]) == 3 and len(gearset["parts"]) == 5
        assembly = (await invoke("assemble",parts=gearset["parts"])).structuredContent
        assert assembly["interferences"] == 0, assembly["pairs"]
        before = set(folder.iterdir())
        for tool, kwargs in [
            ("planetary",dict(module=1,width=4,planets=5)),
            ("planetary_motion",dict(module=1,width=4,rpm=0)),
            ("gear",dict(teeth=24,module=1,width=2,bore=22)),
            ("spring",dict(mean_diameter=8,wire=2,pitch=1,turns=2)),
            ("flange",dict(outer=30,bore=10,thickness=4,bolt_circle=28,hole_diameter=5,holes=6)),
        ]:
            assert (await client.call_tool("sculta_"+tool,kwargs)).isError
        assert set(folder.iterdir()) == before
        from imageio_ffmpeg import read_frames
        motion = (await invoke("planetary_motion", module=1, width=6, rpm=21,
                               seconds=1, fps=12)).structuredContent
        assert motion["ratio"] == 3.5 and motion["carrier_rpm"] == 6
        assert motion["planet_rpm"] == -14
        video = read_frames(motion["path"])
        assert next(video)["size"] == (960, 540)
        frames = list(video)
        assert len(frames) == motion["frames"] == 12 and frames[0] != frames[-1]
        offset = (await invoke("planetary_motion", module=1, width=6, rpm=-21,
                               seconds=1, fps=12, phase_error_deg=10)).structuredContent
        assert offset["carrier_rpm"] == -6 and offset["planet_rpm"] == 14
        assert offset["peak_pair_volume"] > motion["peak_pair_volume"]
        assert offset["interference_frames"] == list(range(12))
        print("Mechanical parts, flange contours and planetary assembly passed")


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        asyncio.run(exercise(Path(folder).resolve()))
