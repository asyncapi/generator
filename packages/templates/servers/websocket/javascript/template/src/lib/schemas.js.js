import { File } from '@asyncapi/generator-react-sdk';
import { CompileOperationSchemas } from '@asyncapi/generator-components';

/**
 * Generates src/lib/schemas.js, the module that compiles the schemas of all operations once.
 * src/api/index.js waits for it before the server listens.
 *
 * @param {object} args Template arguments.
 * @param {object} args.params Template parameters; `asyncapiFileDir` is the directory of the AsyncAPI file, relative to the root of the output.
 * @param {string} args.originalAsyncAPI Original document text; valid JSON selects asyncapi.json,
 * otherwise the generated module references asyncapi.yaml.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated schemas file component.
 */
export default function ({ params, originalAsyncAPI }) {
  // The module is in src/lib, two directories below the root of the output, where asyncapiFileDir starts.
  const asyncapiFileDir = params.asyncapiFileDir ? `../../${params.asyncapiFileDir}` : '../..';

  return (
    <File name="schemas.js">
      <CompileOperationSchemas
        language="javascript"
        originalAsyncAPI={originalAsyncAPI}
        asyncapiFileDir={asyncapiFileDir}
      />
    </File>
  );
}
