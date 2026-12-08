# Nodecode AI for DatoCMS

Private Zero Data Retention AI writing, editing, translation, and SEO metadata assistant for DatoCMS, powered by [Nodecode](https://nodecode.ai/) ([Cyber v1](https://nodecode.ai/cyber)).

Built by Foresight Labs (based in the EU, Netherlands) with architectural [Zero Data Retention](https://nodecode.ai/zero-data-retention): prompts and editorial drafts are processed in memory only, never logged, and never used for training.


## Features

- **Record Editor Sidebar Panel (`Nodecode AI`):** Draft, improve and proofread, expand, summarize, translate, or run custom editorial prompts on any `string`, `text` (plain, Markdown, WYSIWYG), or `seo` field in the active locale.
- **Record Context Awareness:** Reads other text, headline, slug, and Structured Text (DAST) fields on the current record so summaries and SEO metadata stay grounded in your actual content.
- **One-Click Field Dropdown Actions:** Adds a `Nodecode AI` submenu directly to `string`, `text`, and `seo` fields (including inside nested blocks) with a preview modal so nothing is overwritten blindly.
- **Safe SEO Field Merging:** Generates search titles (`<= 60` chars) and meta descriptions (`<= 160` chars) with live character counters while preserving existing Open Graph `image` and `twitter_card` values.
- **Zero Extra Permissions Required:** Uses DatoCMS's native `formValues` and `setFieldValue` hooks (`permissions: []`) - no Content Management API token required.
- **Light & Dark Mode Native:** Built on `datocms-plugin-sdk` v2 and `datocms-react-ui` semantic design tokens.
- **Security Hardened:** Enforces HTTPS for remote endpoints, refuses HTTP `3xx` redirects to protect API keys, redacts secrets from all error surfaces, and includes automatic retry backoff on `429` / `5xx` responses.

## Setup

1. Install **Nodecode AI** from the DatoCMS Plugin Marketplace (or via package name `datocms-plugin-nodecode`).
2. Create an API key at [nodecode.ai/account/keys](https://nodecode.ai/account/keys).
3. In DatoCMS, open **Settings -> Plugins -> Nodecode AI** and enter your API key.
4. Click **Test connection & fetch models** to verify connectivity against `https://api.nodecode.ai/v1/models` and choose your default model (`nodecode-cyber-v1`).
5. Optionally add a brand/editorial style guide, then click **Save settings**.

## Models & API Reference

- [Cyber v1 overview](https://nodecode.ai/cyber) - 1M-context model for long-form writing, technical documentation, and code-aware editorial review.
- [Cyber v1 API documentation](https://nodecode.ai/docs/cyber) - OpenAI-compatible `https://api.nodecode.ai/v1` endpoints.
- [Available models](https://nodecode.ai/docs/models) - Full model catalog and context limits.
- [Pricing](https://nodecode.ai/docs/pricing) - Pay-as-you-go token rates with `$0.009/M` cached input.
- [Zero Data Retention](https://nodecode.ai/zero-data-retention) - Memory-only inference guarantees.

## Development & Testing

Source code and issue tracker: [github.com/nodecode-ai/datocms-plugin-nodecode](https://github.com/nodecode-ai/datocms-plugin-nodecode)

```bash
npm ci
npm run typecheck
npm test
npm run build
```

## License

MIT - Copyright (c) 2026 Foresight Labs.
