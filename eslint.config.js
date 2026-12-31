import js from "@eslint/js";
import tseslint from "typescript-eslint";

const restrictLayers = (files, forbidden) => ({
    files,
    rules: {
        "no-restricted-imports": [
            "error",
            {
                patterns: forbidden.map((layer) => ({
                    group: [`**/${layer}/**`],
                    message: `This layer must not depend on ${layer}.`,
                })),
            },
        ],
    },
});

export default tseslint.config(
    { ignores: ["dist", "node_modules"] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    restrictLayers(["src/domain/**/*.ts"], ["application", "infrastructure"]),
    restrictLayers(["src/application/**/*.ts"], ["infrastructure"])
);
