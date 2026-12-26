import fs from "node:fs";
import { pathToFileURL } from "node:url";
import isSvg from "is-svg";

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

  // Check for app names used in more than one mapping
  const appOwners = new Map();
  for (const mapping of mappingNames) {
    for (const appName of fs.readFileSync(`./mappings/${mapping}`, "utf8").split("|")) {
      const name = appName.trim();
      if (!appOwners.has(name)) appOwners.set(name, new Set());
      appOwners.get(name).add(mapping);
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

  // A quoted * is literal in the shell case pattern, so it never matches
  const quotedWildcards = [];
  for (const mapping of mappingNames) {
    const names = fs.readFileSync(`./mappings/${mapping}`, "utf8").match(/"[^"]*"/g) ?? [];
    for (const name of names) {
      if (name.includes("*")) quotedWildcards.push({ mapping, name });
    }
  }

  if (quotedWildcards.length > 0) {
    console.error("\nError: Wildcards inside quotes (put * outside the quotes):");
    quotedWildcards.forEach(({ mapping, name }) =>
      console.error(`   - ${mapping} - ${name}`)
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

