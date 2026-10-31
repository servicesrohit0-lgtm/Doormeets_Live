import { useEffect, useState } from 'react';
import api from '../../../services/api';

/** The logged-in admin's wallet limit ({ limit, used, left, periodLabel, resetsAt }), or null when none applies. */
const useWalletLimit = (reloadKey) => {
  const [limit, setLimit] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get('/admin/auth/wallet-limit')
      .then((res) => { if (alive) setLimit(res.data?.data || null); })
      .catch(() => { if (alive) setLimit(null); });
    return () => { alive = false; };
  }, [reloadKey]);
  return limit;
};

export default useWalletLimit;
