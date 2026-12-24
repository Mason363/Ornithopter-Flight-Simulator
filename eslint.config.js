import js from "@eslint/js";
import ts from "typescript-eslint";

export default ts.config(
  { ignores: ["dist/", "node_modules/"] },
  js.configs.recommended,
  ...ts.configs.strict,
  {
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-dynamic-delete": "off",
    },
  },
  {
    files: ["src/model/**"],
    rules: {
      "no-restricted-globals": ["error", "window", "document", "navigator", "performance", "localStorage"],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "The model must give the same flight every time." },
        { object: "Date", property: "now", message: "The model has no clock." },
      ],
    },
  },
);
