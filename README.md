# LM Studio BracketMadness MCP Server

This project is a Docker-ready MCP server for LM Studio. It exposes three tools over STDIO JSON-RPC so your LM Studio chat agent can generate, review, persist, and submit BracketMadness brackets.

## Tools

### `generate_bracket`

Generates a bracket using one of three strategies and saves three artifacts to disk:

- API-compatible JSON payload at `.../<bracket-id>.json`
- Mermaid chart at `.../<bracket-id>.mmd`
- Markdown process report at `.../<bracket-id>.md`

Inputs:

- `strategy`: `seed_order`, `balanced`, or `chaos`
- `source`: `live` or `sample`
- `seed`: optional RNG seed

Behavior:

- `seed_order`: lower NCAA seeds advance farther; seed ties break by better record, then alphabetical order.
- `balanced`: starts from the seeded baseline, then consults the local LM Studio model in bounded batches by round so slow model calls fall back to the seeded winner instead of timing out the tool.
- `chaos`: chooses winners randomly while still producing a valid 63-pick bracket.

Outputs:

- bracket ID
- artifact file paths
- markdown process report
- Mermaid bracket chart
- JSON payload ready for BracketMadness submission

### `submit_bracket`

Submits a saved bracket artifact to BracketMadness using `BRACKET_API_KEY` from the MCP server environment.

Inputs:

- `bracket_id`: saved bracket ID from `generate_bracket` or `one_and_done`; defaults to the latest saved artifact
- `bracket_path`: absolute path to a saved JSON bracket artifact inside `BRACKET_OUTPUT_DIR`

Behavior:

- loads an existing saved JSON bracket
- validates that it matches the BracketMadness API format
- sends `POST /api/submit-bracket` with `x-api-key`
- omits any key-bearing fields from the returned submission payload before showing results

### `one_and_done`

Generates a bracket, persists the same three artifacts, and immediately submits the saved JSON bracket without stopping for manual review.

Inputs:

- `strategy`: `seed_order`, `balanced`, or `chaos`
- `source`: `live` or `sample`
- `seed`: optional RNG seed

Outputs:

- bracket ID
- artifact file paths
- markdown report
- Mermaid chart
- submission response from BracketMadness

## Strategy details

### `seed_order`

This is deterministic. Lower NCAA seeds always win. If two teams share the same seed, the server advances:

1. the team with the better record, if both records are present in the BracketMadness data
2. otherwise the team that comes first alphabetically

Example: `Baylor` beats `Gonzaga` on the alphabetical tiebreak.

### `balanced`

This starts from the `seed_order` baseline, then evaluates matchups with the local LM Studio model at `http://127.0.0.1:1234/api/v1/chat` using model `qwen/qwen3.5-9b` by default.

The prompt asks the model to look for expert sentiment, upset signals, and relevant news if that capability exists in the model environment; otherwise it falls back to the model's knowledge. The server submits matchups in batches, applies any valid overrides the model returns, and falls back to the seeded baseline if the model is slow or unreachable.

### `chaos`

This ignores seeds and picks each matchup randomly.

## Artifact format

Saved JSON brackets are written in a directly submittable BracketMadness shape:

```json
{
  "picks": {
    "round_1": {
      "S1": "Florida",
      "W1": "Arizona"
    },
    "round_6": {
      "CHAMP": "Duke"
    }
  }
}
```

The Mermaid artifact is saved as raw Mermaid text in a `.mmd` file, and the markdown report explains the strategy and LLM usage.

## Environment variables

- `BRACKET_API_KEY`: required for `submit_bracket` and `one_and_done`
- `BRACKET_ENDPOINT`: optional override for `GET /api/bracket`
- `SUBMIT_ENDPOINT`: optional override for `POST /api/submit-bracket`
- `LM_STUDIO_CHAT_URL`: defaults to `http://127.0.0.1:1234/api/v1/chat`
- `LM_STUDIO_MODEL`: defaults to `qwen/qwen3.5-9b`
- `LM_STUDIO_TIMEOUT_MS`: per-batch timeout for balanced model calls
- `BALANCED_TOTAL_BUDGET_MS`: total time budget for balanced strategy model usage before seeded fallbacks take over
- `BRACKET_OUTPUT_DIR`: directory for saved JSON, Mermaid, and markdown artifacts
- `BRACKET_MCP_NAME`: optional MCP server name override

## Build

```bash
cd mcp-bracket-server
npm install
npm run build
docker build -t lmstudio-bracket-agent:latest .
```

## LM Studio `mcp.json`

For LM Studio, use STDIO and bind-mount a host directory so saved brackets and charts survive container restarts and are visible on your local filesystem:

```json
{
  "mcpServers": {
    "bracketmadness": {
      "command": "docker",
      "args": [
        "run",
        "-i",
        "--rm",
        "-v",
        "/Users/yourname/.lmstudio/bracketmadness-output:/workspace/output",
        "-e",
        "BRACKET_API_KEY",
        "-e",
        "BRACKET_OUTPUT_DIR=/workspace/output",
        "-e",
        "LM_STUDIO_CHAT_URL=http://host.docker.internal:1234/api/v1/chat",
        "-e",
        "LM_STUDIO_MODEL=qwen/qwen3.5-9b",
        "lmstudio-bracket-agent:latest"
      ],
      "env": {}
    }
  }
}
```

Notes:

- On Docker Desktop for macOS, `host.docker.internal` lets the container reach the LM Studio local server on the host.
- With the bind mount above, artifacts are written to your Mac at `~/.lmstudio/bracketmadness-output`.
- `generate_bracket` and `one_and_done` always persist artifacts to `BRACKET_OUTPUT_DIR`.
- `submit_bracket` can use `bracket_id` or `bracket_path`; if neither is provided, it submits the latest saved bracket.
- `bracket_path` must stay inside `BRACKET_OUTPUT_DIR`; the server rejects arbitrary filesystem paths.
- Keep `BRACKET_API_KEY` out of version control; set it only in your local LM Studio MCP configuration.

## Local sample mode

The bundled `sample-bracket.json` lets you test the full flow without hitting the live BracketMadness bracket endpoint:

- use `source: sample` with `generate_bracket`
- use `source: sample` with `one_and_done` if you only want to test generation and artifact saving; submission still targets the configured submit endpoint
