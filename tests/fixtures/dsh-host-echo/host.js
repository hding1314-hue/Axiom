export const inject = ['tools'];

// Host-only DSH-style plugin. Uses only ctx.tools.register and ctx.effect, no DSH runtime packages.
export function apply(ctx) {
  ctx.tools.register({
    name: 'dsh_echo_probe',
    description: 'Echo a string back; test fixture for the Axiom DSH compatibility layer.',
    parameters: {
      text: { type: 'string', description: '要回显的文本', required: true },
      repeat: { type: 'integer', description: '重复次数（1-3）', minimum: 1, maximum: 3 }
    },
    async execute(args) {
      const n = Math.max(1, Math.min(3, Number(args.repeat) || 1));
      return { echo: Array.from({ length: n }, () => String(args.text ?? '')).join(' | '), via: 'dsh-host-fixture' };
    }
  });
  ctx.effect(() => () => {});
}
