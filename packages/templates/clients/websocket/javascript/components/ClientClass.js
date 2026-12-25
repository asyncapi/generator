import { Text } from '@asyncapi/generator-react-sdk';
import { Constructor } from './Constructor';
import { CloseConnection, RegisterMessageHandler, RegisterErrorHandler, SendOperations, Connect, HandleMessage, RegisterOutgoingProcessor } from '@asyncapi/generator-components';
import { ModuleExport } from './ModuleExport';
import { RegisterReceiveOperations } from './RegisterReceiveOperations';

export function ClientClass({ clientName, serverUrl, endpoints, title, sendOperations, receiveOperations }) {
  return (
    <Text>
      <Text newLines={2}>
        {`class ${clientName} {`}
      </Text>
      <Constructor serverUrl={serverUrl} endpoints={endpoints} />
      <Connect language="javascript" title={title} />
      <RegisterMessageHandler 
        language="javascript" 
        methodParams={['handler']}
      />
      <RegisterReceiveOperations receiveOperations={receiveOperations} />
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
    const compiledSchemas = await compileOperationSchemas();
    // A send and a received message can both wait here. The one that comes second finds the schemas already set.
    if (this.schemasCompiled) {
      return;
    }
    this.compiledSchemas = compiledSchemas;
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
