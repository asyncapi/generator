import { Text } from '@asyncapi/generator-react-sdk';
import { Constructor } from './Constructor';
import { CloseConnection, RegisterMessageHandler, RegisterErrorHandler, SendOperations, Connect, HandleMessage, RegisterOutgoingProcessor } from '@asyncapi/generator-components';
import { ModuleExport } from './ModuleExport';
import { CompileOperationSchemas } from './CompileOperationSchemas';

export function ClientClass({ clientName, serverUrl, title, sendOperations, query }) {
  return (
    <Text>
      <Text newLines={2}>
        {`class ${clientName} {`}
      </Text>
      <Constructor serverUrl={serverUrl} sendOperations={sendOperations} query={query} />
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
      <CompileOperationSchemas sendOperations={sendOperations} />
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
