import { execSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { annotateFont, fontFileName } from "./annotate.js";
import { parseMapping, validate } from "./validate.js";

export const startMarker = "### START-OF-ICON-MAP";
export const endMarker = "### END-OF-ICON-MAP";

function bashLiteral(value) {
	return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function luaString(value) {
	let out = '"';
	for (const char of String(value)) {
		const code = char.codePointAt(0);
		if (char === "\\") out += "\\\\";
		else if (char === '"') out += '\\"';
		else if (char === "\n") out += "\\n";
		else if (char === "\r") out += "\\r";
		else if (char === "\t") out += "\\t";
		else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
			out += `\\${String(code).padStart(3, "0")}`;
		} else {
			out += char;
		}
	}
	return `${out}"`;
}

export function renderBashIconMap(iconMap) {
	return `
${startMarker}
function __icon_map() {
    case "$1" in
${iconMap
	.map(
		({ entries, iconName }) =>
			`   ${entries
				.map((entry) => `${bashLiteral(entry.name)}${entry.wildcard ? "*" : ""}`)
				.join("|")})
        icon_result=${bashLiteral(iconName)}
        ;;`
	)
	.join("\n")}
    *)
        icon_result=":default:"
        ;;
    esac
}
${endMarker}`;
}

export function renderLuaIconMap(iconMap) {
	return `return {
${iconMap
	.map(({ entries, iconName }) =>
		entries
			.map((entry) => `\t[${luaString(entry.name)}] = ${luaString(iconName)},`)
			.join("\n")
	)
	.join("\n")}
}
`;
}

export function build() {
	// Validate mappings before building
	console.log("Validating mappings...");
	validate();
	console.log("Building icon font...");
	try {
		execSync("./node_modules/.bin/svgtofont -s svgs/ -o dist/", {
			stdio: ["inherit", "inherit", "pipe"], // capture stderr only
		});
	} catch (error) {
		// Try to extract filename from error output
		const stderr = error.stderr?.toString() || "";
		const match = stderr.match(/glyph "([^"]+)"/);

		// Show the original error
		if (stderr) {
			process.stderr.write(stderr);
		}

		if (match) {
			console.error(`\n${"-".repeat(60)}`);
			console.error(`Failed to process SVG: ${match[1]}`);
			console.error(
				"This SVG has incompatible features for font conversion."
			);
			console.error(
				`Try fixing with: npx oslllo-svg-fixer -s svgs/${match[1]}.svg -d svgs`
			);
			console.error("-".repeat(60) + "\n");
		}
		process.exit(1);
	}

	console.log("Annotating font with the app mapping...");
	annotateFont(`./dist/${fontFileName}`);

	const iconMap = fs.readdirSync("./mappings").filter((file) => file !== ".DS_Store").map((file) => {
		const iconName = file;
		const { entries, errors } = parseMapping(
			fs.readFileSync(`./mappings/${file}`, "utf8")
		);
		if (errors.length > 0) {
			throw new Error(`Invalid mapping ${file}: ${errors.join("; ")}`);
		}
		return {
			iconName,
			entries,
		};
	});

	const iconMapBashFn = renderBashIconMap(iconMap);

	fs.writeFileSync(
		"./dist/icon_map.sh",
		`#!/usr/bin/env bash
${iconMapBashFn}

# When executed directly (not sourced), map all arguments and print space-separated results.
if [[ "\${BASH_SOURCE[0]}" == "\${0}" ]]; then
    for app_name in "$@"; do
        __icon_map "$app_name"
        printf '%s ' "$icon_result"
    done
    [[ $# -gt 0 ]] && printf '\\n'
fi
`,
		"utf8"
	);

	const iconMapLua = renderLuaIconMap(iconMap);

	fs.writeFileSync("./dist/icon_map.lua", iconMapLua, "utf8");

	// chmod +x ./dist/icon_map.sh
	fs.chmodSync("./dist/icon_map.sh", 0o755);

	const iconMapJson = JSON.stringify(
		iconMap.map(({ iconName, entries }) => {
			return {
				iconName,
				appNames: entries.map(
					(entry) => `${entry.name}${entry.wildcard ? "*" : ""}`
				),
			};
		}),
		null,
		4
	);

	fs.writeFileSync("./dist/icon_map.json", iconMapJson, "utf-8");

	console.log(`\nSuccessfully built ${iconMap.length} icon mappings`);

	return { iconMapBashFn };
}

// only execute if run directly (ESM)
// use url instead of __filename to support pnpm
if (import.meta.url === pathToFileURL(process.argv[1]).toString()) {
	build();
}
