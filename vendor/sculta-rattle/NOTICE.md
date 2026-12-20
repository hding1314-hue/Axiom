# Source attribution

Sculta Rattle 0.1.0 is an independent geometry port by ShuaixinHuang.
The box dimensions, coordinate order, winding and group names derive from
[Forma 0.4.2, make_box](https://github.com/ShuaixinHuang/forma/blob/bbd102391bb58932fdbcc3a5865486ccb5245487/crates/forma-core/src/primitives.rs),
by the Forma (now Sculta) contributors. Upstream: [wrong-nebula/sculta](https://github.com/wrong-nebula/sculta).

Changes dated 2026-12-19 include a shared rectangle-ring generator,
rectangular frusta, direct OBJ output, a command-line interface and geometry tests.
The original code and this adaptation are licensed under GPL-3.0-or-later.

Rattle is a separate toolchain from Anthropic. The optional source kit embeds the unmodified anthropics/rattle source at 3237c1496bb7566637d2bacf51c67d8c984d4e56. Its licenses and notices are included separately. Native compiler packs include the Rattle LICENSE and NOTICE.
