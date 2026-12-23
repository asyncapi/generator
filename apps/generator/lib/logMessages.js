const TEMPLATE_INSTALL_FLAG_MSG = 'because you passed --install flag';

const TEMPLATE_INSTALL_DISK_MSG = 'because the template cannot be found on disk';

const NODE_MODULES_INSTALL = 'Remember that your local template must have its own node_modules installed first, "npm install" is not triggered by the generator.';

const NPM_INSTALL_TRIGGER = 'Installation of template located on disk technically means symlink creation betweed node_modules of the generator and template sources. Your local template must have its own node_modules, "npm install" is not triggered.';

function templateVersion(ver) {
  return `Version of used template is ${ver}.`;
}

function templateSource(localHtmlTemplate) {
  return `Template sources taken from ${localHtmlTemplate}.`;
}

function templateNotFound(templateName) {
  return `${templateName} not found in local dependencies but found it installed as a global package.`;
}

function packageNotAvailable(packageDetails) {
  if (packageDetails?.pkgPath) {
    return `Unable to resolve template location at ${packageDetails.pkgPath}. Package is not available locally.`;
  }
  return `Template is not available locally and expected location is undefined. Known details are: ${JSON.stringify(packageDetails, null, 2)}`;
}

function installationDebugMessage(debugMessage) {
  return `Template installation started ${debugMessage}.`;
}

function templateSuccessfullyInstalled(packageName, packagePath) {
  return `Template ${packageName} successfully installed in ${packagePath}.`;
}

function relativeSourceFileNotGenerated(relativeSourceFile , subject) {
  return `${relativeSourceFile} was not generated because ${subject} specified in template configuration in conditionalFiles was not found in provided AsyncAPI specification file.`;
}

function skipOverwrite(testFilePath) {
  return `Skipping overwrite for: ${testFilePath}`;
}

function conditionalGenerationMatched(conditionalPath) {
  return `${conditionalPath} was not generated because condition specified for this location in template configuration in conditionalGeneration matched.`;
}
// conditionalFiles becomes deprecated with this PR, and soon will be removed.
// TODO: https://github.com/asyncapi/generator/issues/1553
function conditionalFilesMatched(relativeSourceFile) {
  return `${relativeSourceFile} was not generated because condition specified for this file in template configuration in conditionalFiles matched.`;
}

function compileEnabled(dir, output_dir) {
  return `Transpilation of files ${dir} into ${output_dir} started.`;
}

function mappedRefOutsideBaseFolder(ref, mappingKey) {
  // Why: never interpolate the resolved host filesystem path here — it leaks the internal
  // directory layout. Reference the configured mapping key (the mapped base url) instead.
  return `Reference "${ref}" resolves to a location outside the mapped base folder "${mappingKey}" and was blocked to prevent path traversal.`;
}

function mappedRefSymlinkOutsideBaseFolder(ref, mappingKey) {
  // Why: same no-path-leak rule as above. This message is specific to the symlink branch so the
  // user is told the escape happened through a symbolic link rather than `../` traversal.
  return `Reference "${ref}" resolves a symbolic link that points outside the mapped base folder "${mappingKey}" and was blocked to prevent path traversal.`;
}

function errorOpeningFile(filePath) {
  return `Error opening file "${filePath}"`;
}

function fetchSpecError(link, status, statusText) {
  return `Failed to fetch AsyncAPI document from ${link}: HTTP ${status}${statusText}`;
}

function formatInvalidValue(value) {
  if (Array.isArray(value)) {
    try {
      return JSON.stringify(value);
    } catch {
      return '[Array]';
    }
  }
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

function invalidConditionalGenerationObject() {
  return 'Invalid \'conditionalGeneration\' object: expected a plain object mapping filenames to condition definitions';
}

function invalidConditionalGenerationEntry(fileName, def) {
  return `Invalid 'conditionalGeneration' entry for ${fileName}: ${formatInvalidValue(def)}`;
}

function invalidConditionalGenerationValidation(fileName, validation) {
  return `Invalid 'validation' object for ${fileName}: ${formatInvalidValue(validation)}`;
}

module.exports = {
  TEMPLATE_INSTALL_FLAG_MSG,
  TEMPLATE_INSTALL_DISK_MSG,
  NODE_MODULES_INSTALL,
  NPM_INSTALL_TRIGGER,
  templateVersion,
  templateSource,
  templateNotFound,
  packageNotAvailable,
  installationDebugMessage,
  templateSuccessfullyInstalled,
  relativeSourceFileNotGenerated,
  conditionalGenerationMatched,
  conditionalFilesMatched,
  compileEnabled,
  skipOverwrite,
  mappedRefOutsideBaseFolder,
  mappedRefSymlinkOutsideBaseFolder,
  errorOpeningFile,
  fetchSpecError,
  invalidConditionalGenerationObject,
  invalidConditionalGenerationEntry,
  invalidConditionalGenerationValidation
};
