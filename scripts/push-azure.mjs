#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { AppConfigurationClient } from "@azure/app-configuration";
import { DefaultAzureCredential } from "@azure/identity";

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.endpoint) {
    throw new Error("--endpoint is required (e.g. https://my-config.azconfig.io)");
  }

  const configPath = path.resolve(process.cwd(), args.path ?? "config/features.json");
  const raw = await readFile(configPath, "utf8");
  const document = JSON.parse(raw);

  const { validateFeatureDocument } = await import(new URL("../build/validate.js", import.meta.url));

  if (!validateFeatureDocument(document)) {
    throw new Error(`Feature document at ${configPath} failed validation.`);
  }

  const credential = new DefaultAzureCredential();
  const client = new AppConfigurationClient(args.endpoint, credential);

  const label = args.label ?? "comfyconfig";
  const dryRun = Boolean(args["dry-run"]);
  const prune = Boolean(args.prune);

  const desiredFeatureKeys = new Set();
  const desiredAllowlistKeys = new Set();

  for (const feature of document.features) {
    const featureKey = `.appconfig.featureflag@${feature.name}`;
    desiredFeatureKeys.add(featureKey);

    const featureSetting = {
      key: featureKey,
      label,
      contentType: "application/vnd.microsoft.appconfig.ff+json;charset=utf-8",
      value: JSON.stringify({
        id: feature.name,
        enabled: feature.enabled,
        description: feature.description ?? "",
        conditions: {
          clientFilters: []
        }
      })
    };

    if (dryRun) {
      report(`SET ${featureKey}`);
    } else {
      await client.setConfigurationSetting(featureSetting);
    }

    const allowlistKey = `Allowlist:${feature.name}`;
    if (feature.allowlist && feature.allowlist.length > 0) {
      desiredAllowlistKeys.add(allowlistKey);

      const allowlistSetting = {
        key: allowlistKey,
        label,
        contentType: "application/json",
        value: JSON.stringify(feature.allowlist)
      };

      if (dryRun) {
        report(`SET ${allowlistKey}`);
      } else {
        await client.setConfigurationSetting(allowlistSetting);
      }
    } else if (prune) {
      if (dryRun) {
        report(`DELETE ${allowlistKey}`);
      } else {
        await deleteIfExists(client, allowlistKey, label);
      }
    }
  }

  if (document.version) {
    const versionKey = "ComfyConfig:Version";
    if (dryRun) {
      report(`SET ${versionKey}`);
    } else {
      await client.setConfigurationSetting({
        key: versionKey,
        label,
        contentType: "text/plain",
        value: document.version
      });
    }
  }

  if (prune) {
    await pruneKeys(client, label, {
      dryRun,
      desiredFeatureKeys,
      desiredAllowlistKeys
    });
  }

  report("Done");
}

function parseArgs(args) {
  const result = {};
  let currentKey = null;

  for (const arg of args) {
    if (arg.startsWith("--")) {
      const [key, value] = arg.substring(2).split("=", 2);

      if (value !== undefined) {
        result[key] = value;
        currentKey = null;
      } else {
        currentKey = key;
        result[key] = true;
      }
    } else if (currentKey) {
      result[currentKey] = arg;
      currentKey = null;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  return result;
}

async function deleteIfExists(client, key, label) {
  try {
    await client.getConfigurationSetting({ key, label });
  } catch {
    return;
  }

  await client.deleteConfigurationSetting({ key, label });
  report(`DELETE ${key}`);
}

async function pruneKeys(client, label, { dryRun, desiredFeatureKeys, desiredAllowlistKeys }) {
  const existingFeatureKeys = [];
  const featureIterator = client.listConfigurationSettings({
    keyFilter: ".appconfig.featureflag@*",
    labelFilter: label
  });

  for await (const setting of featureIterator) {
    if (!setting.key) {
      continue;
    }
    existingFeatureKeys.push(setting.key);
  }

  for (const key of existingFeatureKeys) {
    if (!desiredFeatureKeys.has(key)) {
      if (dryRun) {
        report(`DELETE ${key}`);
      } else {
        await client.deleteConfigurationSetting({ key, label });
        report(`DELETE ${key}`);
      }
    }
  }

  const allowlistIterator = client.listConfigurationSettings({
    keyFilter: "Allowlist:*",
    labelFilter: label
  });

  for await (const setting of allowlistIterator) {
    if (!setting.key) {
      continue;
    }
    if (!desiredAllowlistKeys.has(setting.key)) {
      if (dryRun) {
        report(`DELETE ${setting.key}`);
      } else {
        await client.deleteConfigurationSetting({ key: setting.key, label });
        report(`DELETE ${setting.key}`);
      }
    }
  }
}

function report(message) {
  process.stdout.write(`${message}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
