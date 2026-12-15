// This script traverse packages/templates and as a result updates template's .ageneratorrc with metadata and their package.json with proper name, then generate lib/templates/BakedInTemplatesList.json
// Run with: `npm run build` always as pretest script

const { readdir, readFile, writeFile, cp, stat } = require('fs/promises');
const path = require('path');
const yaml = require('js-yaml');
const { transpileFiles } = require('@asyncapi/generator-react-sdk');

const MONOREPO_ROOT = path.resolve(__dirname, '../../../');
const GENERATOR_LIB_DIR = path.resolve(__dirname, '../lib');
const OUTPUT_TEMPLATES_INFO_FILE = path.join(GENERATOR_LIB_DIR, 'templates/BakedInTemplatesList.json');
const TEMPLATES_ROOT = path.join(MONOREPO_ROOT, 'packages/templates');
// No need to add dirs that start with `.`
const IGNORED_DIRS = ['test', '__tests__', '__fixtures__', '__snapshots__', 'components', 'helpers', 'node_modules', 'coverage', '__transpiled'];
// npm strips files with these names from published tarballs, so they must never appear
// under a template's `template/` folder (see assertNoNpmStrippedTemplateFiles).
const NPM_STRIPPED_FILENAMES = ['.gitignore', '.npmignore'];

// Templates structure inside generator/packages/templates must follow this opinionated naming convention:
// `dir` is the type folder, `type` the singular name used in metadata and package name,
// `protocolScoped` means paths are `dir/protocol/target[/stack]` instead of `dir/target`.
const TEMPLATE_TYPES = [
  { dir: 'docs', type: 'docs', protocolScoped: false },
  { dir: 'clients', type: 'client', protocolScoped: true },
  { dir: 'sdks', type: 'sdk', protocolScoped: true },
  { dir: 'configs', type: 'config', protocolScoped: false },
  { dir: 'servers', type: 'server', protocolScoped: true },
];

// Comment injected above the metadata block of every baked-in template's .ageneratorrc.
const METADATA_COMMENT = '# The metadata block below is auto-generated from the template folder structure - do not edit it manually. Learn more: https://www.asyncapi.com/docs/tools/generator/baked-in-templates';

async function main() {
  const allTemplatesInfo = [];
  /*
  * 1. First we travers all templates in packages/templates and collect their metadata.
  */
  const templates = await collectTemplates(TEMPLATES_ROOT);

  /*
  * 1b. Fail fast if any template ships a file npm would strip from the tarball.
  */
  await assertNoNpmStrippedTemplateFiles(templates);

  for (const { dir, relPath } of templates) {
    /*
    * 2. Get metadata of single template.
    */
    const meta = getTemplateMeta(relPath);
    const { protocolScoped } = TEMPLATE_TYPES.find(t => t.dir === relPath[0]);

    // For types like docs and configs: require type and target and no others
    if (!protocolScoped && (!meta.target || meta.protocol)) {
      console.warn(`⚠️ Skipping template at ${dir}, wrong metadata for ${meta.type}: ${relPath.join('/')}`);
      continue;
    }
    // For types like clients and sdks: require type, protocol, and target.
    if (protocolScoped && (!meta.protocol || !meta.target)) {
      console.warn(`⚠️ Skipping template at ${dir}, not enough metadata for ${meta.type}: ${relPath.join('/')}`);
      continue;
    }

    /*
    * 3. Update template's config YAML .ageneratorrc with metadata object
    */ 
    const ageneratorrcPath = path.join(dir, '.ageneratorrc');
    await updateAGeneratorRc(ageneratorrcPath, meta);

    /*
    * 4. Update template's package.json with the proper template name
    */
    const pkgPath = path.join(dir, 'package.json');
    const pkgName = await updatePackageJson(pkgPath, meta);
    if (!pkgName) continue;

    /*
    * 5. Transpile the template files to make them available as part of the generator by default
    */
    await transpileTemplate(dir, path.join(GENERATOR_LIB_DIR, 'templates', getTranspiledGeneratorTemplatePath(pkgName)));

    /*
    * 6. Save template information for the BakedInTemplatesList.json file.
    */
    const templateInfo = getTranspiledTemplateInfo(meta, pkgName);
    allTemplatesInfo.push(templateInfo);
  }

  /*
  * 7. Get all templates info and write it to BakedInTemplatesList.json.
  */
  await updateTemplatesInfoFile(allTemplatesInfo);

  console.log(`Updated ${allTemplatesInfo.length} templates and generated ${OUTPUT_TEMPLATES_INFO_FILE}`);
}

/**
 * Generates an object with the transpiled template information.
 * 
 * @param {Object} meta - The metadata of the template.
 * @param {string} pkgName - The name of the package.
 * @returns {Object} An object containing the template information.
 */
function getTranspiledTemplateInfo(meta, pkgName) {
  return {
    name: pkgName,
    type: meta.type,
    ...(meta.protocol && { protocol: meta.protocol }),
    target: meta.target,
    ...(meta.stack && { stack: meta.stack }),
  };
}

/**
 * Transpiles the template files from the given template path to the output directory.
 * This function makes sure that bundled templates are already transpiled with react engine,
 * so they can be used directly without further processing.
 * 
 * @param {string} templatePath - The path to the template directory.
 * @param {string} outputDir - The directory where the transpiled files will be written.
 * @returns {Promise<void>} A promise that resolves when the transpilation is complete.
 */
async function transpileTemplate(templatePath, outputDir) {
  try {
    await transpileFiles(templatePath, path.join(outputDir, '__transpiled'), { recursive: true });
    
    const shouldCopy = (src) => {
      return (
        !src.includes('__transpiled') &&
        !src.includes('node_modules') &&
        !src.includes('test')
      );
    };
    
    await cp(templatePath, outputDir, { 
      filter: shouldCopy,
      recursive: true
    });

    const mvnwStat = await stat(path.join(outputDir, 'template/mvnw')).catch(() => null);
    if (mvnwStat && process.platform !== 'win32' && (mvnwStat.mode & 0o111) === 0) {
      throw new Error(`mvnw is not executable (mode ${(mvnwStat.mode & 0o777).toString(8)})`);
    }
  } catch (error) {
    throw new Error(`Error during template transpilation at ${templatePath}: ${error.message}`);
  }
}

function isIgnored(name) {
  return IGNORED_DIRS.includes(name) || name.startsWith('.');
}

/**
 * Extracts template metadata from the path segments and normalizes the type.
 * @param {string[]} segments - The path segments of the template.
 * @returns {Object} The metadata object.
 */
function getTemplateMeta(segments) {
  if (!segments.length) return {};

  const typePath = segments[0];
  const templateType = TEMPLATE_TYPES.find(t => t.dir === typePath);
  if (!templateType) throw new Error(`Invalid template type path: ${typePath}. Allowed paths are: ${TEMPLATE_TYPES.map(t => t.dir).join(', ')}`);

  const { type } = templateType;

  // e.g. docs/html or configs/yaml
  // assumption is that types that are not protocol scoped have only one segment after the type that always describes the target
  if (!templateType.protocolScoped && segments.length === 2) {
    const [, target] = segments;
    return { type, target };
  }
  
  const [, protocol, target, stack] = segments;
  return stack
    ? { type, protocol, target, stack }
    : { type, protocol, target };
}

/**
 * Generates a template name based on the metadata.
 * Format: `core-template-{type}-{protocol}-{target}-{stack}`.
 * If protocol/stack are not provided, they're omitted.
 * @param {Object} meta - The metadata of the template.
 * @returns {string|undefined} The generated template name, or undefined if not enough info.
 */
function getTemplateName(meta) {
  const { type, protocol, target, stack } = meta;
  const parts = [type, protocol, target, stack]
    .filter(Boolean)
    .map(s => String(s).toLowerCase());
  const name = parts.join('-');
  return name ? `core-template-${name}` : undefined;
}

/**
 * Generates a template path relative to generator library
 * @param {string} pkgName - The name of the package.
 * @returns {string} The generated template path.
 */
function getTranspiledGeneratorTemplatePath(pkgName) {
  return path.join('bakedInTemplates', pkgName);
}

/**
 * Recursively collects templates from the given directory.
 * A template is considered valid if it contains both 'package.json' and '.ageneratorrc' files.
 * The function returns an array of objects, each containing the directory path and relative path
 * from the templates root.
 * @param {string} dir - The directory to search for templates.
 * @param {string[]} [relPath=[]] - The relative path from the templates root.
 * @param {Object[]} [result=[]] - The accumulated results containing valid templates.
 * @returns {Promise<Object[]>} A promise that resolves to an array of objects, each containing the directory path and relative path of a valid template.
 * 
 * @example
 * // Example of returned object:
 * [
 *   {
 *     dir: '/path/to/template/dir',
 *     relPath: ['clients', 'websocket', 'javascript']
 *   },
 *   {
 *     dir: '/path/to/another/template/dir',
 *     relPath: ['docs', 'html']
 *   }
 * ]
 */
async function collectTemplates(dir, relPath = [], result = []) {
  const fullTemplatesDir = path.resolve(__dirname, dir);
  const entries = await readdir(fullTemplatesDir, { withFileTypes: true });

  for (const entry of entries) {
    if (isIgnored(entry.name)) continue;

    const fullPath = path.join(fullTemplatesDir, entry.name);
    if (entry.isDirectory()) {
      const subEntries = await readdir(fullPath);
      if (subEntries.includes('package.json') && subEntries.includes('.ageneratorrc')) {
        const relPathToTemplateSegments = [...relPath, entry.name];

        result.push({ dir: fullPath, relPath: relPathToTemplateSegments });
      } else {
        const relPathSegments = [...relPath, entry.name];
        await collectTemplates(fullPath, relPathSegments, result);
      }
    }
  }
  return result;
}

/**
 * Fails the build when a file under a template's `template/` folder is named
 * `.gitignore` or `.npmignore`. npm removes such files from published tarballs,
 * so they would silently never reach generated projects (see #2343); templates
 * must ship them as `{.gitignore}` / `{.npmignore}` instead, which the generator
 * renames back during generation.
 *
 * @param {Object[]} templates - Templates collected by collectTemplates.
 * @returns {Promise<void>}
 * @throws {Error} When any offending file is found, listing all of them.
 */
async function assertNoNpmStrippedTemplateFiles(templates) {
  const offenders = [];
  for (const { dir } of templates) {
    await collectNpmStrippedFiles(path.join(dir, 'template'), offenders);
  }
  if (offenders.length) {
    const list = offenders.map(file => `  - ${path.relative(MONOREPO_ROOT, file)}`).join('\n');
    throw new Error(
      `Template files named ${NPM_STRIPPED_FILENAMES.join(' or ')} are stripped by npm from published tarballs ` +
      `and would never reach generated projects. Rename them to {.gitignore} / {.npmignore}:\n${list}`
    );
  }
}

/**
 * Recursively collects files named `.gitignore` or `.npmignore` under a directory.
 *
 * @param {string} dir - The directory to search.
 * @param {string[]} offenders - Accumulated offending file paths.
 * @param {boolean} [isTemplateRoot=true] - Whether `dir` is a template's top-level
 *   `template/` folder, the only directory allowed to be absent.
 * @returns {Promise<void>}
 * @throws {Error} When a directory other than an absent top-level `template/`
 *   folder cannot be read, so validation never silently passes on a read failure.
 */
async function collectNpmStrippedFiles(dir, offenders, isTemplateRoot = true) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (isTemplateRoot && err.code === 'ENOENT') {
      return; // A template without a template/ folder has nothing to check.
    }
    throw new Error(`Error reading template directory at ${dir}: ${err.message}`);
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectNpmStrippedFiles(fullPath, offenders, false);
    } else if (NPM_STRIPPED_FILENAMES.includes(entry.name)) {
      offenders.push(fullPath);
    }
  }
}

/**
 * Reads, updates, and writes the .ageneratorrc YAML file with the new metadata,
 * injecting a comment above the metadata block that marks it as auto-generated.
 * @async
 * @param {string} ageneratorrcPath - Path to the .ageneratorrc file.
 * @param {Object} meta - Metadata object to set.
 * @returns {Promise<void>}
 * @throws {Error} When the .ageneratorrc file cannot be read or parsed, or when writing it back fails.
 */
async function updateAGeneratorRc(ageneratorrcPath, meta) {
  let ageneratorrc;
  try {
    const ageneratorrcContent = await readFile(ageneratorrcPath, 'utf-8');
    ageneratorrc = yaml.load(ageneratorrcContent) || {};
  } catch (e) {
    throw new Error(`Error reading .ageneratorrc at ${ageneratorrcPath}: ${e.message}`);
  }
  ageneratorrc.metadata = {
    type: meta.type,
    ...(meta.protocol && { protocol: meta.protocol }),
    target: meta.target,
    ...(meta.stack && { stack: meta.stack }),
  };
  // Why: yaml.dump cannot emit comments, so the notice is re-added above metadata on every build.
  const newAgeneratorrcContent = yaml.dump(ageneratorrc, { lineWidth: 120 }).replace(/^metadata:/m, `${METADATA_COMMENT}\nmetadata:`);
  await writeFile(ageneratorrcPath, newAgeneratorrcContent);
}

/**
 * Reads, updates, and writes the package.json file with the proper name.
 * @param {string} pkgPath - Path to the package.json file.
 * @param {Object} meta - Metadata object used to generate the package name.
 * @returns {Promise<string|undefined>} The new (or unchanged) package name, or undefined if error.
 */
async function updatePackageJson(pkgPath, meta) {
  let pkg;
  try {
    pkg = JSON.parse(await readFile(pkgPath, 'utf-8'));
  } catch (e) {
    throw new Error(`Error reading package.json at ${pkgPath}: ${e.message}`);
  }
  const expectedName = getTemplateName(meta);
  if (!expectedName) return undefined;
  if (pkg.name !== expectedName) {
    pkg.name = expectedName;
    await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)  }\n`);
  }
  return pkg.name;
}

/**
 * Writes the collected templates info into BakedInTemplatesList.json, but only includes templates
 * that are already defined in dependencies or devDependencies of the generator's package.json.
 * @param {Array} allTemplatesInfo - Array of template info objects.
 */
async function updateTemplatesInfoFile(allTemplatesInfo) {
  allTemplatesInfo.sort((a, b) => a.name.localeCompare(b.name));
  const body = JSON.stringify(allTemplatesInfo, null, 2);
  await writeFile(OUTPUT_TEMPLATES_INFO_FILE, body);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});