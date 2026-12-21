import { File } from '@asyncapi/generator-react-sdk';
import { CompileOperationSchemas } from '@asyncapi/generator-components';

/**
 * Generates schemas.js, the module that compiles the schemas of all operations once for every client instance.
 * It is generated next to the client file, which requires it.
 *
 * @param {object} args Template arguments.
 * @param {object} args.params Template parameters; `asyncapiFileDir` is the directory of the AsyncAPI file in the output.
 * @param {string} args.originalAsyncAPI Original document text; valid JSON selects asyncapi.json,
 * otherwise the generated module references asyncapi.yaml.
 * @returns {import('@asyncapi/generator-react-sdk').File} Generated schemas file component.
 */
export default function ({ params, originalAsyncAPI }) {
  return (
    <File name="schemas.js">
      <CompileOperationSchemas
        language="javascript"
        originalAsyncAPI={originalAsyncAPI}
        asyncapiFileDir={params.asyncapiFileDir}
      />
    </File>
  );
}
