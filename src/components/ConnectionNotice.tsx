import { useEffect } from 'react';
import { CloudOff, Wifi } from 'lucide-react';
import { useConnection } from '../connection';

/**
 * A small, non-blocking note that the connection dropped, and that it came back. It never covers
 * the canvas controls: on phones it is a slim bar under the header and the controls step down.
 */
export function ConnectionNotice() {
  const online = useConnection((s) => s.online);
  const reconnected = useConnection((s) => s.reconnected);
  const visible = !online || reconnected;
  useEffect(() => {
    document.body.toggleAttribute('data-offline', visible);
    return () => document.body.removeAttribute('data-offline');
  }, [visible]);
  if (!visible) return null;
  return (
    <div className="connection-notice" role="status" data-online={online}>
      {online ? <Wifi size={16} aria-hidden="true" /> : <CloudOff size={16} aria-hidden="true" />}
      <span>
        {online
          ? 'Back online. Syncing your changes…'
          : "You're offline. Your canvases are saved on this device."}
      </span>
    </div>
  );
}
