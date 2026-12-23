const tseslint = require("@electron-toolkit/eslint-config-ts");
const reactHooks = require("eslint-plugin-react-hooks");
const jsxA11y = require("eslint-plugin-jsx-a11y");

module.exports = tseslint.config(
  { ignores: ["out/**", "release/**", "resources/**"] },
  ...tseslint.configs.recommended,
  {
    files: [
      "src/renderer/**/*.{ts,tsx}",
      "src/studio/**/*.{ts,tsx}",
      "src/space/**/*.{ts,tsx}",
    ],
    plugins: { "react-hooks": reactHooks },
    rules: {
      // Only the classic hook rules: v7 also bundles the React Compiler rules
      // (purity, set-state-in-effect, …) into "recommended", and those fire on
      // generated shadcn/ui files and on established effect patterns.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    // Accessibility (WCAG 2.2 AA / EN 301 549): static checks for labels,
    // roles, keyboard access and alt texts. axe-core covers the rendered
    // pages in the end-to-end tests (e2e/accessibility.spec.ts).
    files: [
      "src/renderer/**/*.tsx",
      "src/studio/**/*.tsx",
      "src/space/**/*.tsx",
    ],
    ...jsxA11y.flatConfigs.recommended,
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      // `role` on our own components (MessageBubble) is a prop, not ARIA.
      "jsx-a11y/aria-role": ["error", { ignoreNonDOM: true }],
      // Focusing the field of an inline editor the user just opened (rename,
      // edit) is deliberate focus management, not focus stolen on page load.
      // Plain DOM elements are still checked.
      "jsx-a11y/no-autofocus": ["error", { ignoreNonDOM: true }],
      // Radix checkboxes render a <button>; a wrapping <label> labels it.
      "jsx-a11y/label-has-associated-control": [
        "error",
        { controlComponents: ["Checkbox", "Switch"], depth: 3 },
      ],
    },
  },
  {
    files: ["src/main/**/*.ts", "src/shared/**/*.ts"],
    rules: {
      // In the main process's CJS bundle a default import of @turf/area
      // becomes require(...), the module object instead of the function
      // ("area is not a function"). Unit tests (ESM) do not see this.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ImportDeclaration[source.value='@turf/area'] > ImportDefaultSpecifier",
          message:
            "Use the named import `{ area }` from @turf/area; the default import breaks in the main-process CJS bundle.",
        },
      ],
    },
  },
  {
    // Shipped as it is to run on Claude Desktop's Node.js: plain CommonJS.
    files: ["src/main/services/ai/agent-gateway/claude-desktop-bridge.js"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/explicit-function-return-type": "off",
    },
  },
  {
    rules: {
      // Prefix convention for deliberately unused parameters/variables (e.g. callback signatures).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
);
