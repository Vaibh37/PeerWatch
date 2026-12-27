import { useEffect, useState } from 'react';
import { Landing } from './components/Landing';
import { RoomView } from './components/RoomView';
import { ToastContainer } from './components/ToastContainer';
import { parseRoomInvite } from './lib/roomSecret';
import type { RoomCredentials } from './types';

interface ActiveSession {
  credentials: RoomCredentials;
  displayName: string;
  expectsPartner: boolean;
}

export default function App() {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [initialHash, setInitialHash] = useState<string | null>(() => {
    const hash = window.location.hash;
    return hash && hash.includes('.') ? hash : null;
  });

  useEffect(() => {
    const hash = window.location.hash;
    if (hash && hash.includes('.')) {
      setInitialHash(hash);
    }

    const onHashChange = () => {
      const nextHash = window.location.hash;
      if (!nextHash) {
        setSession(null);
        return;
      }
      void parseRoomInvite(nextHash).then((parsed) => {
        if (parsed && session && parsed.roomId !== session.credentials.roomId) {
          setSession({ credentials: parsed, displayName: session.displayName, expectsPartner: true });
        }
      });
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [session]);

  const handleEnterRoom = (credentials: RoomCredentials, displayName: string, expectsPartner: boolean) => {
    window.history.replaceState(null, '', credentials.fragment);
    setSession({ credentials, displayName, expectsPartner });
  };

  const handleExitRoom = () => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    setInitialHash(null);
    setSession(null);
  };

  return (
    <div className="h-full w-full bg-[#08080A] text-[#F4F4F6]">
      {session ? (
        <RoomView
          key={session.credentials.roomId}
          credentials={session.credentials}
          displayName={session.displayName}
          expectsPartner={session.expectsPartner}
          onExit={handleExitRoom}
        />
      ) : (
        <Landing
          initialInviteFragment={initialHash}
          onEnterRoom={handleEnterRoom}
        />
      )}
      <ToastContainer />
    </div>
  );
}
