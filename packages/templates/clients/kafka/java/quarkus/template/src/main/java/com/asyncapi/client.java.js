import { FileHeaderInfo } from '@asyncapi/generator-components';
import { getClientName, getInfo, getServer } from '@asyncapi/generator-helpers';
import { File } from '@asyncapi/generator-react-sdk';
import { EndpointDependencies } from '../../../../../../components/dependencies/EndpointDependencies';
import ClientEndpoint from '../../../../../../components/ClientEndpoint';

export default function ({ asyncapi, params }) {
  const server = getServer(asyncapi.servers(), params.server);
  const info = getInfo(asyncapi);
  const channels = asyncapi.channels();
  const name = `${getClientName(asyncapi, false, '', 'java')}Resource`;
  const fileName = `${name}.java`;
  const operations = asyncapi.operations();

  return (
    <File name={fileName}>
      <FileHeaderInfo
        info={info}
        server={server}
        language="java"
      />
      <EndpointDependencies />
      <ClientEndpoint className={name} operations={operations} channels={channels} />
    </File>
  );
}
