"""Compare two built CLIs, including process startup and stdout capture."""
import argparse
import statistics
import subprocess
import time

CASES = [
    ("extrude", "2", "0", "0", "1", "0", "0", "1"),
    ("sweep", "0", "0", "1", "0", "0", "1", "--", "0","0","0","1","1","2"),
    ("cyl", "10", "2", "@0.001"),
    ("box", "40", "24", "12"),
    ("frustum", "40", "30", "16", "10", "20"),
    ("cyl", "5", "10", "64"),
    ("cone", "5", "0", "10", "64"),
    ("pipe", "12", "9", "30", "96"),
    ("sphere", "5", "64", "32"),
    ("torus", "8", "2", "64", "32"),
    ("revolve", "64", "8", "-12", "10", "0", "6", "12"),
]

def sample(binary, case):
    start = time.perf_counter_ns()
    result = subprocess.run([binary, *case], check=True, capture_output=True, timeout=10)
    return result.stdout, (time.perf_counter_ns() - start) / 1e6

def compare(binaries, rounds):
    for case in CASES:
        expected = sample(binaries[0], case)[0]
        if not expected or sample(binaries[1], case)[0] != expected:
            raise ValueError(f"{case[0]}: outputs differ or are empty")
        times = [[], []]
        for i in range(rounds):
            for j in (i % 2, 1 - i % 2):
                data, elapsed = sample(binaries[j], case)
                if data != expected:
                    raise ValueError(f"{case[0]}: output changed")
                times[j].append(elapsed)
        print(case[0], "median end-to-end ms per invocation")
        for binary, measurements in zip(binaries, times):
            print(binary, f"{statistics.median(measurements):.4f}")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binaries", nargs=2)
    parser.add_argument("--rounds", type=int, default=50)
    args = parser.parse_args()
    if args.rounds < 2:
        parser.error("use at least two rounds")
    compare(args.binaries, args.rounds)
