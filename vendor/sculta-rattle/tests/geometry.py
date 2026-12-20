import math
import random
import subprocess
import sys
import unittest
from collections import Counter
from pathlib import Path

BIN = sys.argv.pop(1)


def run(*args):
    return subprocess.run([BIN, *map(str, args)], text=True, capture_output=True, timeout=5)


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def cross(a, b):
    x, y, z = a
    i, j, k = b
    return y*k-z*j, z*i-x*k, x*j-y*i


def dot(a, b):
    return sum(x*y for x, y in zip(a, b))


class RotationalGeometry(unittest.TestCase):
    def check_mesh(self, args, chi, expected):
        result = run(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        vertices = []
        edges = Counter()
        successor = {}
        faces = 0
        volume = 0.0
        for line in result.stdout.splitlines():
            kind, *values = line.split()
            if kind == "v":
                point = tuple(map(float, values))
                self.assertTrue(all(map(math.isfinite, point)))
                vertices.append(point)
            elif kind == "f":
                face = [int(x)-1 for x in values]
                self.assertTrue(all(0 <= i < len(vertices) for i in face))
                self.assertEqual(len(face), len(set(face)))
                # Record the next half-edge in each face.
                for a,b,c in zip(face, face[1:]+face[:1], face[2:]+face[:2]):
                    successor[a,b] = (b,c)
                faces += 1
                edges.update(zip(face, face[1:]+face[:1]))
                a = vertices[face[0]]
                for i in range(1, len(face)-1):
                    b, c = vertices[face[i]], vertices[face[i+1]]
                    self.assertGreater(math.hypot(*cross(sub(b,a), sub(c,a))), 0)
                    volume += dot(a, cross(b,c))/6
        self.assertEqual(len(vertices), len(set(vertices)))
        for (a,b), count in edges.items():
            self.assertEqual((count, edges[b,a]), (1,1))
        # Walk next(twin(edge)) around each vertex. Reject split fans.
        unseen = set(successor)
        visited = set()
        while unseen:
            edge = next(iter(unseen))
            self.assertNotIn(edge[0], visited)
            visited.add(edge[0])
            start = edge
            while edge in unseen:
                unseen.remove(edge)
                edge = successor[edge[::-1]]
            self.assertEqual(edge, start)
        self.assertEqual(len(visited), len(vertices))
        self.assertEqual(len(vertices)-len(edges)//2+faces, chi)
        self.assertAlmostEqual(volume, expected, delta=expected*0.01)

    def test_rotations(self):
        pi = math.pi
        for args, chi, volume in [
            (("cyl",2,3,64),2,12*pi),
            (("cylinder",2,3,64),2,12*pi),
            (("cone",2,0,3,64),2,4*pi),
            (("cone",0,2,3,64),2,4*pi),
            (("cone",2,1,3,64),2,7*pi),
            (("pipe",3,2,4,64),0,20*pi),
            (("sphere",2,64,48),2,32*pi/3),
            (("torus",4,1,64,48),0,8*pi*pi),
            (("revolve",64,1,-3,2,0,1,3),2,14*pi),
        ]:
            with self.subTest(args=args):
                self.check_mesh(args, chi, volume)

    def test_sections(self):
        square = (0,0,0,2,3,2,3,0)
        self.check_mesh(("extrude",4,*square),2,24)
        self.check_mesh(("sweep",*square,"--",0,0,-2,2,3,0,-1,0,2),2,24)
        self.check_mesh(("extrude",2,0,0,1,0,0,1),2,1)
        for args in [("extrude",1,0,0,2,2,0,2,2,0),
                     ("extrude",1,0,0,1,0,2,0),
                     ("sweep",*square,"--",0,0,1,1,2,1),
                     ("sweep",*square,"--",0,0,0,1e30,0,1),
                     ("sweep",*square),("extrude",-1,*square)]:
            result = run(*args)
            self.assertEqual((result.returncode,result.stdout),(2,""))

    def test_precision(self):
        for radius in (1,10,100):
            result = run("cyl",radius,2,"@0.001")
            n = (result.stdout.count("v ")-2)//2
            self.assertLessEqual(radius*(1-math.cos(math.pi/n)),0.001)
            self.assertGreater(radius*(1-math.cos(math.pi/(n-1))),0.001)
        self.check_mesh(("sphere",2,"@0.001","@0.001"),2,32*math.pi/3)
        self.check_mesh(("torus",4,1,"@0.005","@0.001"),0,8*math.pi**2)
        self.assertEqual(run("cyl",2,3,4096).stdout.count("v "),8194)
        for value in ("@0","@1e-20","@nan","@-1"):
            result = run("cyl",10,2,value)
            self.assertEqual((result.returncode,result.stdout),(2,""))

    def test_invalid_profiles(self):
        for args in [("cone",0,0,2,6), ("pipe",1,2,3,6), ("torus",1,1,6,4),
                     ("sphere","nan",8,4), ("cyl",1,2,"3.5"), ("revolve",8,1,0,2,-1)]:
            result = run(*args)
            self.assertEqual((result.returncode, result.stdout), (2,""))


class Geometry(unittest.TestCase):
    def check_solid(self, args, x, y, u, v, h):
        result = run(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        vertices, faces, labels = [], [], []
        for line in result.stdout.splitlines():
            tag, *fields = line.split()
            if tag == "v":
                self.assertEqual(len(fields), 3)
                vertices.append(tuple(map(float, fields)))
            elif tag == "g":
                labels.append(fields[0])
            else:
                self.assertEqual(tag, "f")
                faces.append([int(i)-1 for i in fields])
        self.assertEqual(labels, ["top", "bottom", "front", "back", "left", "right"])
        self.assertEqual(len(faces), 6)
        self.assertEqual(len(vertices), 8)
        expected = {(sx*w/2, sy*d/2, z) for w, d, z in [(x, y, -h/2), (u, v, h/2)]
                    for sx in [-1, 1] for sy in [-1, 1]}
        self.assertEqual(set(vertices), expected)
        edges = Counter()
        volume = 0
        for face in faces:
            self.assertEqual(len(face), 4)
            self.assertEqual(len(set(face)), 4)
            self.assertTrue(all(0 <= i < 8 for i in face))
            edges.update(zip(face, face[1:] + face[:1]))
            a, b, c, d = [vertices[i] for i in face]
            for p, q in [(b, c), (c, d)]:
                signed = dot(a, cross(sub(p, a), sub(q, a)))
                self.assertGreater(signed, 0)
                volume += signed / 6
        self.assertEqual(len(edges), 24)
        for (a, b), count in edges.items():
            self.assertEqual((count, edges[b, a]), (1, 1))
        exact = h * (2*x*y + x*v + u*y + 2*u*v) / 6
        self.assertTrue(math.isclose(volume, exact, rel_tol=1e-11))

    def test_examples(self):
        for args in [("box", 40, 24, 12), ("frustum", 40, 30, 16, 10, 20)]:
            self.assertEqual(run(*args).stdout, Path("examples", args[0]+".obj").read_text())

    def test_box(self):
        self.check_solid(("box", 40, 24, 12), 40, 24, 40, 24, 12)

    def test_varied_frusta(self):
        rng = random.Random(42)
        for _ in range(50):
            dims = [rng.randint(1, 1000) / 8 for _ in range(5)]
            self.check_solid(["frustum", *dims], *dims)

    def test_invalid(self):
        for args in [[], ["sphere", 1], ["box", 1, 2], ["box", 1, 2, 3, 4],
                     ["frustum", 1, 1, 0, 1, 1]] + [
                         ["box", 1, x, 2] for x in ["0", "-1", "nan", "inf", "1e-9", "abc"]]:
            result = run(*args)
            self.assertEqual((result.returncode, result.stdout), (2, ""))
            self.assertIn("Usage", result.stderr)


if __name__ == "__main__":
    unittest.main()
