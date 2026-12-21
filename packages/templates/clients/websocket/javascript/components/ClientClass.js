import { Text } from '@asyncapi/generator-react-sdk';
import { Constructor } from './Constructor';
import { CloseConnection, RegisterMessageHandler, RegisterErrorHandler, SendOperations, Connect, HandleMessage, RegisterOutgoingProcessor } from '@asyncapi/generator-components';
import { ModuleExport } from './ModuleExport';

export function ClientClass({ clientName, serverUrl, title, sendOperations }) {
  return (
    <Text>
      <Text newLines={2}>
        {`class ${clientName} {`}
      </Text>
      <Constructor serverUrl={serverUrl} />
      <Connect language="javascript" title={title} />
      <RegisterMessageHandler 
        language="javascript" 
        methodParams={['handler']}
      />
      <RegisterErrorHandler
        language="javascript" 
        methodParams={['handler']}
      />
      <RegisterOutgoingProcessor language="javascript" />
      <HandleMessage 
        language="javascript" 
        methodParams={['message', 'cb']}
      />
      <Text indent={2} newLines={2}>
        {
          `/**
 * Initialize and compile all schemas for operations defined, send and receive.
 * The schemas module compiles them once for all client instances, so only the first call does the work.
 * Subsequent calls will be ignored if schemas are already compiled.
 * 
 * @returns {Promise<void>}
 * @throws {Error} If schema compilation fails for any operation
 */
async compileOperationSchemas() {
  if (this.schemasCompiled) {
    return;
  }

  try {
    this.compiledSchemas = await compileOperationSchemas();
    this.schemasCompiled = true;
    console.log('Schemas initialized successfully for operations:', Object.keys(this.compiledSchemas).join(', '));
  } catch (error) {
    console.error('Error initializing schemas:', error);
    this.schemasCompiled = false;
    // A new error for each caller: client instances share the error of a failed compilation, so its message must stay as it is.
    throw new Error(\`Schema compilation failed: \${error instanceof Error ? error.message : String(error)}\`, { cause: error });
  }
}`
        }
      </Text>
      <SendOperations 
        language="javascript" 
        sendOperations={sendOperations} 
        clientName={clientName} 
      />
      <CloseConnection language="javascript" />
      <Text>
        {'}'}
      </Text>
      <ModuleExport clientName={clientName} />
    </Text>
  );
}
