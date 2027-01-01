// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/*',
      // Generated multi-megabyte catalogue data; linting its single-line literal exhausts the Node heap.
      'src/services/food-catalogue/food-catalogue.published.generated.ts',
      'src/services/food-catalogue/food-catalogue.published.generated.entries/*.ts',
    ],
  },
  {
    settings: {
      // import/namespace otherwise parses the generated module when linting files that import it.
      'import/ignore': [
        // Preserve eslint-config-expo's setting; flat config replaces arrays.
        'node_modules[\\\\/]+@?react-native',
        'food-catalogue\\.published\\.generated\\.ts$',
      ],
    },
  },
]);
