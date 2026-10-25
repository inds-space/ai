import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [{
    name: "raw-markdown",
    enforce: "pre",
    transform(code: string, id: string) {
      if (id.endsWith(".md")) return `export default ${JSON.stringify(code)}`;
    },
  }],
  test: { environment: "node" },
});
