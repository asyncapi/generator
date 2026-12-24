import { File } from '@asyncapi/generator-react-sdk';
import { getInfo, getTitle, toKebabCase, toSingleLine } from '@asyncapi/generator-helpers';

// Why: the generated server needs the @asyncapi/keeper that this template is released with. The package.json of the template has that version,
// and the release updates it there, so it is read from that file. The generator runs this file from the __transpiled folder next to that
// package.json and bundles no JSON, which is why it is a require and not an import.
const { dependencies: templateDependencies } = require('../package.json');

/**
 * Generates the package.json of the WebSocket server project.
 *
 * @param {object} args Template arguments.
 * @param {object} args.asyncapi Parsed AsyncAPI document that gives the package name, description and version.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated package.json file component.
 * @throws {Error} If the AsyncAPI document has no info object or no title.
 */
export default function ({ asyncapi }) {
  const info = getInfo(asyncapi);
  const packageJson = {
    name: toKebabCase(getTitle(asyncapi)),
    // Why: the Parser returns undefined for a document without info.description, and JSON.stringify drops an undefined property.
    description: toSingleLine(info.description() || '').trim(),
    version: info.version(),
    scripts: {
      start: 'node src/api/index.js',
      example: 'node example.js'
    },
    // src/api/index.js calls URL.parse, which Node.js has from version 22.1.0.
    engines: {
      node: '>=22.1.0'
    },
    dependencies: {
      '@asyncapi/keeper': `^${templateDependencies['@asyncapi/keeper']}`,
      ws: '^8'
    }
  };

  return (
    <File name="package.json">
      {`${JSON.stringify(packageJson, null, 2)}\n`}
    </File>
  );
}
