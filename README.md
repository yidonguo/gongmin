# 128 Civics Studio

A bilingual civics practice site for the 2025 USCIS 128-question bank, designed for phone use and ready for Cloudflare Workers static asset deployment.

## Local setup

1. Install dependencies:

```bash
npm i
```

2. Generate the question dataset from the English and Chinese PDFs:

```bash
npm run generate:data
```

3. Add your OpenAI key to `.env`:

```bash
cp .env.example .env
```

4. Generate audio files locally into `public/audio`:

```bash
npm run generate:audio
```

Helpful variants:

```bash
npm run generate:audio -- --dry-run
npm run generate:audio -- --langs=en
npm run generate:audio -- --questions-only
npm run generate:audio -- --overwrite
```

5. Start the frontend:

```bash
npm run dev
```

The site now plays static mp3 files directly. If audio does not play, check that the expected files exist under `public/audio/questions/...` and `public/audio/answers/...`.

## Deploy to Cloudflare Worker

1. Login to Cloudflare:

```bash
npx wrangler login
```

2. Build the static site:

```bash
npm run build
```

3. Run it locally through Workers:

```bash
npm run worker:dev
```

4. Deploy to your Worker:

```bash
npm run worker:deploy
```

The Worker deployment is configured by `wrangler.toml`, which serves the built `dist` folder as static assets and uses single-page-app fallback for client-side routes.

You do not need to add `OPENAI_API_KEY` to Cloudflare for deployment, because audio is generated locally before upload.

## Files you will likely care about

- `src/App.tsx`: main bilingual study interface, category folding, answer reveal, and dictation loop.
- `scripts/generate_audio.mjs`: local batch generator that creates static mp3 files with OpenAI speech.
- `wrangler.toml`: Cloudflare Worker static asset config.
- `.env.example`: local placeholder for the OpenAI key used during audio generation.
- `scripts/build_civics_data.py`: data generator that turns the source PDFs into `src/data/civicsData.json`.
