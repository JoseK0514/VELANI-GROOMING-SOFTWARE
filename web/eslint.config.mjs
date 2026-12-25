import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * What an effect hands back is called when it ends. A short arrow hands back
 * whatever its one call returns, and scrollIntoView returns a promise.
 */
const effectsHandBackNothing = {
  files: ["**/*.ts", "**/*.tsx"],
  rules: {
    "no-restricted-syntax": [
      "error",
      {
        selector: 'CallExpression[callee.name=/^use(Layout|Insertion)?Effect$/] > ArrowFunctionExpression[expression=true]:not([body.type="ArrowFunctionExpression"])',
        message: "Put braces around the body of this effect, so it hands back nothing by accident.",
      },
    ],
  },
};

const config = [...nextVitals, ...nextTs, effectsHandBackNothing, { ignores: [".next/**", "next-env.d.ts", "src/api/schema.d.ts"] }];

export default config;
