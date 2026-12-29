const path = require('node:path');
const { readFile } = require('node:fs/promises');
const Generator = require('@asyncapi/generator');
const { verifyDirectoryStructure, getDirElementsRecursive } = require('@asyncapi/generator-helpers');

jest.setTimeout(100000);

const PACKAGE_JSON = 'package.json';

/**
 * Generates a project from a template and snapshots every generated file.
 *
 * @param {string} template Template directory.
 * @param {string} outputPath Directory to generate into.
 * @param {string} asyncapiPath AsyncAPI document to generate from.
 * @param {object} params Template parameters.
 * @returns {Promise<void>}
 */
async function generateAndVerify(template, outputPath, asyncapiPath, params) {
  const generator = new Generator(template, outputPath, { forceWrite: true, templateParams: params });
  await generator.generateFromFile(asyncapiPath);
  const directoryElements = await getDirElementsRecursive(outputPath);
  await verifyDirectoryStructure(directoryElements.filter((element) => element.name !== PACKAGE_JSON), outputPath);

  // Why: the generated package.json has the version of @asyncapi/keeper that the template depends on, and a release changes that version.
  // A snapshot of the version would fail on every release, so the version is compared with the template and kept out of the snapshot.
  const templatePackageJson = JSON.parse(await readFile(path.join(template, PACKAGE_JSON), 'utf8'));
  const packageJson = JSON.parse(await readFile(path.join(outputPath, PACKAGE_JSON), 'utf8'));
  expect(packageJson.dependencies['@asyncapi/keeper']).toBe(`^${templatePackageJson.dependencies['@asyncapi/keeper']}`);
  expect(packageJson).toMatchSnapshot({ dependencies: { '@asyncapi/keeper': expect.any(String) } }, PACKAGE_JSON);
}

module.exports = { generateAndVerify };
