module.exports = {
  forbidden: [
    {
      name: "no-provider-imports-in-domain",
      severity: "error",
      from: { path: "^packages/modules/.+/(domain|application)/" },
      to: { path: "node_modules/(?!@freebyrd)" },
    },
    {
      name: "no-deep-cross-module-import",
      severity: "error",
      from: { path: "^packages/modules/([^/]+)/" },
      to: {
        path: "^packages/modules/([^/]+)/",
        pathNot: "^packages/modules/$1/",
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.base.json" },
  },
};
