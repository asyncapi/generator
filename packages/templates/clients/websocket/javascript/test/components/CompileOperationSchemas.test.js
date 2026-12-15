import path from 'path';
import { render } from '@asyncapi/generator-react-sdk';
import { Parser, fromFile } from '@asyncapi/parser';
import { CompileOperationSchemas } from '../../components/CompileOperationSchemas';

const parser = new Parser();

const asyncapiFilePath = path.resolve(
  __dirname,
  '../../../test/__fixtures__/asyncapi-websocket-components.yml'
);

describe('CompileOperationSchemas component', () => {
  let parsedAsyncAPIDocument;

  beforeAll(async () => {
    const parseResult = await fromFile(parser, asyncapiFilePath).parse();
    parsedAsyncAPIDocument = parseResult.document;
  });

  it('renders correctly with send operations from AsyncAPI doc', async () => {
    const sendOperations = parsedAsyncAPIDocument.operations().filterBySend();

    const result = await render(
      <CompileOperationSchemas sendOperations={sendOperations} />
    );

    expect(result).toMatchSnapshot();
  });

  it('renders empty output when send operations is empty', async () => {
    const result = await render(
      <CompileOperationSchemas sendOperations={[]} />
    );

    expect(result).toBe('');
  });

  it('renders empty output when send operations is null', async () => {
    const result = await render(
      <CompileOperationSchemas sendOperations={null} />
    );

    expect(result).toBe('');
  });

  it('renders empty output when sendOperations is undefined', async () => {
    const result = await render(
      <CompileOperationSchemas />
    );

    expect(result).toBe('');
  });

  it('compiles schemas once across concurrent calls and allows retry after failure', async () => {
    const sendOperations = parsedAsyncAPIDocument.operations().filterBySend();
    const rendered = await render(
      <CompileOperationSchemas sendOperations={sendOperations} />
    );

    const buildClient = (compileSchemasByOperationId) => {
      const factory = new Function(
        'compileSchemasByOperationId',
        'asyncapiFilepath',
        `return class TestClient {
          constructor() {
            this.compiledSchemas = {};
            this.schemasCompiled = false;
            this.schemaCompilationPromise = null;
            this.sendOperationsId = ${JSON.stringify(sendOperations.map((op) => op.id()))};
          }
          ${rendered}
        };`
      );
      const Client = factory(compileSchemasByOperationId, asyncapiFilePath);
      return new Client();
    };

    const compileMock = jest.fn(async (_filepath, opId) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { opId };
    });
    const client = buildClient(compileMock);

    await Promise.all([
      client.compileOperationSchemas(),
      client.compileOperationSchemas(),
      client.compileOperationSchemas()
    ]);

    expect(compileMock).toHaveBeenCalledTimes(sendOperations.length);
    expect(client.schemasCompiled).toBe(true);
    expect(client.schemaCompilationPromise).toBeNull();

    await client.compileOperationSchemas();
    expect(compileMock).toHaveBeenCalledTimes(sendOperations.length);

    let shouldFail = true;
    const retryMock = jest.fn(async (_filepath, opId) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (shouldFail) {
        throw new Error('boom');
      }
      return { opId };
    });
    const retryClient = buildClient(retryMock);

    const results = await Promise.allSettled([
      retryClient.compileOperationSchemas(),
      retryClient.compileOperationSchemas()
    ]);

    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(results[0].reason.message).toBe('Schema compilation failed: boom');
    expect(retryClient.schemasCompiled).toBe(false);
    expect(retryClient.schemaCompilationPromise).toBeNull();

    shouldFail = false;
    await retryClient.compileOperationSchemas();
    expect(retryClient.schemasCompiled).toBe(true);
    expect(retryMock).toHaveBeenCalledTimes(1 + sendOperations.length);
  });
});