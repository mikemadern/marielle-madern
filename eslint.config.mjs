// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'
import vueA11y from 'eslint-plugin-vuejs-accessibility'
import prettier from 'eslint-config-prettier'

export default withNuxt(
  // Made by scripts/texts.mjs
  { ignores: ['app/texts.generated.ts', 'app/texts-generated/', 'worker/texts.generated.mjs'] },
  // Accessibility rules for Vue templates (WCAG), as a first safety net while writing.
  // Real testing with axe in the browser follows in phase 5 and 7.
  ...vueA11y.configs['flat/recommended'],
  prettier,
  {
    rules: {
      // Some of our component names consist of one word, such as Icon
      'vue/multi-word-component-names': 'off',
    },
  },
)
