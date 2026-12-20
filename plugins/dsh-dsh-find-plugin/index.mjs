// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
import { registerDshPlugin } from '../../server/dsh-compat.mjs';
export default async function register(api) {
  return registerDshPlugin(api, { entryUrl: new URL("./upstream/lib/index.js", import.meta.url).href, packageName: "dsh-find-plugin", config: {} });
}
