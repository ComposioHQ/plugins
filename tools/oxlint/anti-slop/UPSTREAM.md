# Anti-slop lint rules

Copied from the [install-anti-slop assets](https://github.com/dmmulroy/anti-slop/tree/63dbb09f73438e550a6991dc6d778f979ffbf183/skills/install-anti-slop/assets/anti-slop) at commit `63dbb09f73438e550a6991dc6d778f979ffbf183`. The [MIT license](LICENSE) and [ESLint Stylistic attribution](vendor/eslint-stylistic/UPSTREAM.md) travel with the copy.

The local `propertyName` type accepts the two property fields it reads, which also describe object methods in Oxlint 1.96.

The repository uses its own statement-spacing policy. `no-object-parameters`, `no-runtime-typeof`, `no-unknown-parameters`, and `no-unsafe-dictionary-type` are opt-in because the runners and tests use these types and checks while decoding external values. The Effect plugin rules apply to runner code.
