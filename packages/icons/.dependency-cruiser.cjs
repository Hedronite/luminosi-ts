const root = require("../../.dependency-cruiser.cjs");

module.exports = {
  ...root,
  forbidden: [
    {
      name: "no-circular",
      comment: "W-16: no import cycles.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-unresolvable",
      comment: "W-17: an unresolvable import is broken, deep ones too.",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-optional-peer-import",
      comment: "W-19: optional peers (React, R3F) are imported only from react entries, adapters and apps.",
      severity: "error",
      from: { pathNot: "^src/react/" },
      to: {
        dependencyTypes: ["npm-peer"],
        path: "(^|/)(react|react-dom|@react-three/[^/]+)(/|$)",
      },
    },
    ...root.forbidden,
  ],
  options: { ...root.options, tsConfig: { fileName: "tsconfig.json" } },
};
