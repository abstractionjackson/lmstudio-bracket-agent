import { mkdirSync, readFileSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { BRACKET_OUTPUT_DIR } from "./config.js";
import type { ApiPicks } from "./picks.js";
import type { Strategy } from "./bracket.js";

export interface BracketArtifact {
  bracketId: string;
  strategy: Strategy;
  source: "live" | "sample";
  createdAt: string;
  bracketJsonPath: string;
  mermaidPath: string;
  reportPath: string;
}

const ensureDir = () => mkdirSync(BRACKET_OUTPUT_DIR, { recursive: true });
const latestManifestPath = () => join(BRACKET_OUTPUT_DIR, "latest.json");
const manifestPath = (id: string) => join(BRACKET_OUTPUT_DIR, `${id}.manifest.json`);
const bracketPath = (id: string) => join(BRACKET_OUTPUT_DIR, `${id}.json`);
const mermaidPath = (id: string) => join(BRACKET_OUTPUT_DIR, `${id}.mmd`);
const reportPath = (id: string) => join(BRACKET_OUTPUT_DIR, `${id}.md`);
const isWithinOutputDir = (path: string) => {
  const outputDir = realpathSync(BRACKET_OUTPUT_DIR);
  const candidate = realpathSync(path);
  const rel = relative(outputDir, candidate);
  return rel === "" || (!rel.startsWith("..") && rel !== "..");
};

export const createBracketId = (strategy: Strategy): string => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${strategy}-${timestamp}`;
};

export const saveArtifacts = (input: {
  bracketId: string;
  strategy: Strategy;
  source: "live" | "sample";
  picks: ApiPicks;
  mermaid: string;
  report: string;
}): BracketArtifact => {
  ensureDir();
  const artifact: BracketArtifact = {
    bracketId: input.bracketId,
    strategy: input.strategy,
    source: input.source,
    createdAt: new Date().toISOString(),
    bracketJsonPath: bracketPath(input.bracketId),
    mermaidPath: mermaidPath(input.bracketId),
    reportPath: reportPath(input.bracketId),
  };

  writeFileSync(artifact.bracketJsonPath, JSON.stringify({ picks: input.picks }, null, 2), "utf-8");
  writeFileSync(artifact.mermaidPath, input.mermaid, "utf-8");
  writeFileSync(artifact.reportPath, input.report, "utf-8");
  writeFileSync(manifestPath(input.bracketId), JSON.stringify(artifact, null, 2), "utf-8");
  writeFileSync(latestManifestPath(), JSON.stringify(artifact, null, 2), "utf-8");
  return artifact;
};

export const loadArtifact = (input: { bracketId?: string; bracketPath?: string }) => {
  ensureDir();
  if (input.bracketPath) {
    const resolvedPath = resolve(input.bracketPath);
    if (!isWithinOutputDir(resolvedPath)) {
      throw new Error(`bracket_path must point to a saved artifact inside ${BRACKET_OUTPUT_DIR}.`);
    }
    const raw = JSON.parse(readFileSync(resolvedPath, "utf-8")) as { picks?: ApiPicks } | ApiPicks;
    return {
      sourcePath: resolvedPath,
      picks: (raw as any).picks ?? raw,
    };
  }
  const id = input.bracketId ?? "latest";
  const manifestFile = id === "latest" ? latestManifestPath() : manifestPath(id);
  if (!existsSync(manifestFile)) {
    throw new Error(`Saved bracket '${id}' was not found in ${BRACKET_OUTPUT_DIR}.`);
  }
  const manifest = JSON.parse(readFileSync(manifestFile, "utf-8")) as BracketArtifact;
  const payload = JSON.parse(readFileSync(manifest.bracketJsonPath, "utf-8")) as { picks: ApiPicks };
  return {
    manifest,
    sourcePath: manifest.bracketJsonPath,
    picks: payload.picks,
  };
};
