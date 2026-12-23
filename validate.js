import fs from "node:fs";
import { pathToFileURL } from "node:url";
import isSvg from "is-svg";

// Characters that are interpreted by bash case patterns / double-quoted strings
// or that break out of the generated Lua long-bracket string.
const UNSAFE_NAME_CHARS = /[$`\\[\]\u0000-\u001f\u007f-\u009f]/;

/**
 * Mapping file names become icon names in icon_map.sh and icon_map.lua.
 */
export function validateMappingName(iconName) {
  if (!/^:[A-Za-z0-9_-]+:$/.test(iconName)) {
    return `Mapping file name must look like :snake_case_name: (got ${JSON.stringify(iconName)})`;
  }
  return null;
}

/**
 * Parse a mapping file into its app name entries.
 * Every entry must be a double-quoted literal, optionally followed by a `*`
 * wildcard outside the quotes: `"App Name"`, `"App Name"*`.
 */
export function parseMapping(content) {
  const entries = [];
  const errors = [];
  const trimmed = content.trim();

  if (!trimmed) {
    return { entries, errors: ["Mapping file is empty"] };
  }

  for (const part of trimmed.split("|")) {
    const raw = part.trim();
    // A quoted pipe is split apart here and fails the grammar below.
    const match = /^"([^"]*)"(\*)?$/.exec(raw);
    if (!match) {
      errors.push(
        `Invalid mapping entry ${JSON.stringify(raw)} (expected "App Name" or "App Name"*)`
      );
      continue;
    }

    const name = match[1];
    if (!name) {
      errors.push("Empty app name");
      continue;
    }
    if (name.includes("*")) {
      errors.push(
        `Wildcard inside quotes in ${JSON.stringify(raw)} (put * outside the quotes)`
      );
      continue;
    }
    const unsafe = name.match(UNSAFE_NAME_CHARS);
    if (unsafe) {
      errors.push(
        `Unsafe character ${JSON.stringify(unsafe[0])} in mapping entry ${JSON.stringify(name)}`
      );
      continue;
    }

    entries.push({ name, wildcard: Boolean(match[2]) });
  }

  return { entries, errors };
}

function isValidSVG(filePath) {
  try {
    const content = fs.readFileSync(filePath, "utf8");
    
    // Check if file is empty
    if (!content.trim()) {
      return { valid: false, error: "File is empty" };
    }
    
    // Use is-svg library for validation
    if (!isSvg(content)) {
      return { valid: false, error: "Not a valid SVG" };
    }
    
    return { valid: true };
  } catch (error) {
    return { valid: false, error: error.message };
  }
}

export function validate() {
  const mappingFiles = fs.readdirSync("./mappings").filter((file) => file !== ".DS_Store");
  const svgFiles = fs.readdirSync("./svgs").filter((file) => file !== ".DS_Store");

  const mappingNames = new Set(mappingFiles);
  const svgNames = new Set(svgFiles.map((f) => f.replace(".svg", "")));

  let hasErrors = false;

  // Check for malformed SVGs
  const malformedSvgs = [];
  for (const svgFile of svgFiles) {
    const filePath = `./svgs/${svgFile}`;
    const validation = isValidSVG(filePath);
    if (!validation.valid) {
      malformedSvgs.push({ file: svgFile.replace(".svg", ""), error: validation.error });
    }
  }

  if (malformedSvgs.length > 0) {
    console.error("\nError: Invalid SVG files:");
    malformedSvgs.forEach(({ file, error }) => 
      console.error(`   - ${file} - ${error}`)
    );
    hasErrors = true;
  }

  // Check for mappings without corresponding SVGs
  const missingMappings = [];
  for (const mapping of mappingNames) {
    if (!svgNames.has(mapping)) {
      missingMappings.push(mapping);
    }
  }

  if (missingMappings.length > 0) {
    console.error("\nError: Mappings without corresponding SVGs:");
    missingMappings.forEach((m) => console.error(`   - ${m}`));
    hasErrors = true;
  }

  // Reject mapping names and contents that could inject into the generated
  // bash case patterns or Lua strings.
  const invalidMappingNames = [];
  const invalidMappingContents = [];
  for (const mapping of mappingNames) {
    const nameError = validateMappingName(mapping);
    if (nameError) {
      invalidMappingNames.push({ mapping, error: nameError });
    }
    const { errors } = parseMapping(
      fs.readFileSync(`./mappings/${mapping}`, "utf8")
    );
    if (errors.length > 0) {
      invalidMappingContents.push({ mapping, errors });
    }
  }

  if (invalidMappingNames.length > 0) {
    console.error("\nError: Invalid mapping file names:");
    invalidMappingNames.forEach(({ mapping, error }) =>
      console.error(`   - ${JSON.stringify(mapping)} - ${error}`)
    );
    hasErrors = true;
  }

  if (invalidMappingContents.length > 0) {
    console.error("\nError: Invalid mapping contents:");
    invalidMappingContents.forEach(({ mapping, errors }) => {
      console.error(`   - ${mapping}`);
      errors.forEach((error) => console.error(`     - ${error}`));
    });
    hasErrors = true;
  }

  // Check for app names used in more than one mapping
  const appOwners = new Map();
  for (const mapping of mappingNames) {
    const { entries } = parseMapping(
      fs.readFileSync(`./mappings/${mapping}`, "utf8")
    );
    for (const { name, wildcard } of entries) {
      const appName = `"${name}"${wildcard ? "*" : ""}`;
      if (!appOwners.has(appName)) appOwners.set(appName, new Set());
      appOwners.get(appName).add(mapping);
    }
  }

  const duplicateApps = [...appOwners].filter(([, owners]) => owners.size > 1);

  if (duplicateApps.length > 0) {
    console.error("\nError: App names in more than one mapping:");
    duplicateApps.forEach(([name, owners]) =>
      console.error(`   - ${name} - ${[...owners].join(", ")}`)
    );
    hasErrors = true;
  }

  // Report orphaned SVGs (informational, not an error)
  const orphanedSvgs = [];
  for (const svg of svgNames) {
    if (!mappingNames.has(svg)) {
      orphanedSvgs.push(svg);
    }
  }

  if (orphanedSvgs.length > 0) {
    console.log("\nInfo: SVGs without mappings (utility icons):");
    orphanedSvgs.forEach((s) => console.log(`   - ${s}`));
  }

  // Summary
  console.log(`\nValidated ${mappingNames.size} mappings against ${svgNames.size} SVGs`);

  if (hasErrors) {
    console.error("\nValidation failed\n");
    process.exit(1);
  } else {
    console.log("All mappings have corresponding SVGs\n");
  }

  return { hasErrors };
}

// only execute if run directly (ESM)
if (import.meta.url === pathToFileURL(process.argv[1]).toString()) {
  validate();
}

