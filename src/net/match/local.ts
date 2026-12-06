// A `?lag=` match (#162), apart from the rest of the match (#346): it alone
// needs the fake network, so the app loads it only when the flag is set.
import { limitsOf } from '../../sim/sanitize';
import type { MatchSetup } from '../../sim/setup';
import { FakeNetwork, VirtualClock, type LinkSpec } from '../transport/fake';
import { NetSession } from '../lockstep/session';
import { hostSequencer } from '../transport/transport';
import { NetMatch } from '.';

/**
 * A match against bots with the sequencer behind a simulated link (`?lag=`,
 * #162): NetSession in the real game, with no other player. The fake
 * network's clock follows real time.
 */
export function localMatch(setup: MatchSetup, seat: number, link: Partial<LinkSpec>): NetMatch {
  const clock = new VirtualClock();
  const net = new FakeNetwork(clock, 1);
  net.link('me', 'host', link);
  const hostT = net.transport('host');
  // virtual time starts with the first frame, like the sequencer
  let t0 = -1;
  const m = new NetMatch({
    session: () => new NetSession({ setup, seat, transport: net.transport('me'), host: 'host', clock: () => clock.now }),
    remote: null,
    seat,
    peers: [],
    leader: 'host',
    clock: () => clock.now,
    cleanup: () => undefined,
    clockSync: () => {
      if (t0 < 0) t0 = performance.now();
      clock.advanceTo(performance.now() - t0);
    },
  });
  m.makeSeq = () => hostSequencer(hostT, { limits: limitsOf(m.session.world), seats: [{ seat, team: seat, peer: 'me' }], clock: () => clock.now });
  return m;
}
