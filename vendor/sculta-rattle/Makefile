SHELL := /bin/bash
BIN := build/sculta-rattle
.PHONY: all test native native-test clean
all: $(BIN)

$(BIN): src/main.rt Makefile
	mkdir -p build
	@command -v rustc >/dev/null || { echo "Install rustc or open studio/index.html in a browser"; exit 1; }
	sed '1{/^#!\[dialect(Rust)\][[:space:]]*$$/d;}' $< > build/main.rs
	rustc --edition=2021 -D warnings -O build/main.rs -o $@

test: $(BIN)
	bash tests/toolchain.sh
	python3 tests/geometry.py $(BIN)

TOOLCHAIN := bash tools/rattle-toolchain.sh
export RATTLE_DIR RATTLE_CACHE RATTLE_SOURCE RATTLE_LIBS
.PHONY: compiler-doctor compiler-source compiler native-check
compiler-doctor:
	@$(TOOLCHAIN) doctor

compiler-source:
	@$(TOOLCHAIN) source

compiler:
	@$(TOOLCHAIN) build

.PHONY: compiler-pack
compiler-pack: compiler
	bash tools/embedded.sh pack

EMBEDDED := $(if $(strip $(RATTLE_DIR)),,$(wildcard vendor/rattle))
ifneq ($(EMBEDDED),)
native:
	bash tools/embedded.sh native
else ifeq ($(RATTLE_LIBS),source)
native: compiler
	bash tools/embedded.sh source
else
native: compiler
	mkdir -p build
	dir=$$($(TOOLCHAIN) path) && cd "$$dir" && bazel build --output_groups=code //library/{core,os,access,heap,global,alloc,std}
	dir=$$($(TOOLCHAIN) path) && cd "$$dir" && build/rattle build --unproved --crate-name sculta_rattle \
	  --output "$(CURDIR)/build/sculta-rattle-native" --library-crates core,os,access,heap,global,alloc,std \
	  $$(for c in core os access heap global alloc std; do echo $$c=bazel-bin/library/$$c/$$c.rti; done) \
	  "sculta_rattle=$(CURDIR)/src/main.rt,core,std"
endif

native-test: native
	python3 tests/geometry.py build/sculta-rattle-native

native-check: test native-test
	python3 tests/compare_cli.py $(BIN) build/sculta-rattle-native --rounds 2

.PHONY: cli-musl
cli-musl: src/main.rt
	mkdir -p build
	sed '1{/^#!\[dialect(Rust)\][[:space:]]*$$/d;}' $< > build/compat.rs
	rustc --target x86_64-unknown-linux-musl --edition=2021 -D warnings -O -C strip=symbols -C linker=rust-lld build/compat.rs -o build/sculta-rattle-musl
	python3 tests/geometry.py build/sculta-rattle-musl

clean:
	rm -rf build

.PHONY: showcase-test showcase-video
showcase-test:
	@python3 -c "import numpy" || { echo "Install Python 3 and NumPy (python3 -m pip install numpy)"; exit 1; }
	mkdir -p build
	python3 showcase/check.py

build/depth.so: showcase/depth.cpp
	mkdir -p build
	$(CXX) -std=c++17 -O3 -shared -fPIC $< -o $@

showcase-video: LANG_FLAG = --en
showcase-video: MOVIE = Sculta-Rattle-EN
showcase-video-zh: MOVIE = Sculta-Rattle
.PHONY: showcase-video-zh
showcase-video showcase-video-zh: showcase-test build/depth.so
	set -o pipefail; python3 showcase/render.py $(LANG_FLAG) | ffmpeg -y -loglevel error -f rawvideo -pix_fmt rgb24 -s 1920x1080 -r 25 -i - -an -c:v libx264 -threads 4 -preset veryfast -crf 24 -pix_fmt yuv420p build/silent.mp4
	ffmpeg -y -loglevel error -i build/silent.mp4 -i build/music.wav -c:v copy -c:a aac -movflags faststart showcase/$(MOVIE).mp4

.PHONY: studio studio-test
studio: showcase-test
	python3 showcase/pack.py
	python3 studio/pack.py

studio-test: studio
	python3 tests/studio.py

.PHONY: mcp mcp-test
mcp: $(BIN)
	@python3 tools/sculta_mcp.py

mcp-test: $(BIN)
	python3 tests/mcp_stdio.py
