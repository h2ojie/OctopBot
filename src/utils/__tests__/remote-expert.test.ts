import { remoteExpertTag } from '../remote-expert';

const label = (connection: string) => (connection ? `Remote · ${connection}` : 'Remote');

describe('remoteExpertTag', () => {
  it('is undefined for a local expert', () => {
    expect(remoteExpertTag({}, label)).toBeUndefined();
    expect(
      remoteExpertTag({ bridge: false, bridge_connection_name: 'Lab' }, label),
    ).toBeUndefined();
  });

  it('names the bridge link of a remote expert', () => {
    expect(remoteExpertTag({ bridge: true, bridge_connection_name: ' Lab ' }, label)).toBe(
      'Remote · Lab',
    );
  });

  it('falls back to the bare label without a link name', () => {
    expect(remoteExpertTag({ bridge: true }, label)).toBe('Remote');
    expect(remoteExpertTag({ bridge: true, bridge_connection_name: '  ' }, label)).toBe('Remote');
  });
});
