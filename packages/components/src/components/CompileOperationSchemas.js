import { Text } from '@asyncapi/generator-react-sdk';
import { toJSStringLiteral } from '@asyncapi/generator-helpers';
import { unsupportedLanguage } from '../utils/ErrorHandling';

/**
 * @typedef {'javascript'} Language
 * Supported programming languages for the module that compiles the schemas of the operations.
 */

/**
 * Gives the name of the AsyncAPI file that the `createAsyncapiFile` hook of `@asyncapi/generator-hooks` writes into the generated project.
 *
 * @private
 * @param {string} originalAsyncAPI - The text of the AsyncAPI document the project is generated from.
 * @returns {string} `asyncapi.json` for a JSON document and `asyncapi.yaml` for any other.
 */
function getAsyncapiFileName(originalAsyncAPI) {
  try {
    JSON.parse(originalAsyncAPI);
    return 'asyncapi.json';
  } catch {
    return 'asyncapi.yaml';
  }
}

/**
 * Per-language source of the module. Each entry gets the path of the AsyncAPI file,
 * relative to the directory of the generated module, and returns the whole module.
 *
 * @type {Record<Language, function(string): string>}
 */
const compileOperationSchemasConfig = {
  javascript: (asyncapiFilepath) => `const path = require('node:path');
const { compileSchemasForAllOperations } = require('@asyncapi/keeper');

const asyncapiFilepath = path.resolve(__dirname, ${toJSStringLiteral(asyncapiFilepath)});

// The result of the first call, kept so that the AsyncAPI document is parsed and its schemas are compiled only once.
let compiledSchemas;

/**
 * Compiles the payload schemas of all operations of the AsyncAPI document, send and receive.
 * The first call does the work. Every later call returns the same result, also while the first call is still running.
 *
 * @returns {Promise<Object<string, Array<function>>>} The compiled schema validator functions of every operation, by operation id.
 * @throws {Error} If the AsyncAPI document cannot be parsed or a schema cannot be compiled. The next call then tries again.
 */
function compileOperationSchemas() {
  if (!compiledSchemas) {
    compiledSchemas = compileSchemasForAllOperations(asyncapiFilepath).catch((error) => {
      compiledSchemas = undefined;
      throw error;
    });
  }
  return compiledSchemas;
}

module.exports = { compileOperationSchemas };`
};

/**
 * Renders a module that compiles the payload schemas of all operations of the AsyncAPI document, send and receive, with `@asyncapi/keeper`.
 * The module exports `compileOperationSchemas()`, which parses the document and compiles the schemas once for the whole process
 * and returns the compiled schema validator functions by operation id. A client and a server render the same module.
 *
 * The module reads the AsyncAPI file that the `createAsyncapiFile` hook of `@asyncapi/generator-hooks` writes into the generated project.
 *
 * @param {Object} props - Component props.
 * @param {Language} props.language - The target programming language.
 * @param {string} props.originalAsyncAPI - The text of the AsyncAPI document the project is generated from. The hook writes a JSON document as `asyncapi.json` and any other as `asyncapi.yaml`.
 * @param {string} [props.asyncapiFileDir='.'] - The directory of the AsyncAPI file, relative to the directory of the generated module.
 * @returns {JSX.Element} A Text component that contains the whole module.
 * @throws {Error} When the specified language is not supported.
 *
 * @example
 * import { File } from "@asyncapi/generator-react-sdk";
 * import { CompileOperationSchemas } from "@asyncapi/generator-components";
 *
 * // A template file that generates schemas.js next to the AsyncAPI file.
 * export default function ({ originalAsyncAPI, params }) {
 *   return (
 *     <File name="schemas.js">
 *       <CompileOperationSchemas
 *         language="javascript"
 *         originalAsyncAPI={originalAsyncAPI}
 *         asyncapiFileDir={params.asyncapiFileDir}
 *       />
 *     </File>
 *   );
 * }
 */
export function CompileOperationSchemas({ language, originalAsyncAPI, asyncapiFileDir = '.' }) {
  const supportedLanguages = Object.keys(compileOperationSchemasConfig);

  if (!supportedLanguages.includes(language)) {
    throw unsupportedLanguage(language, supportedLanguages);
  }

  const asyncapiFilepath = `${asyncapiFileDir}/${getAsyncapiFileName(originalAsyncAPI)}`;

  return (
    <Text>
      {compileOperationSchemasConfig[language](asyncapiFilepath)}
    </Text>
  );
}
