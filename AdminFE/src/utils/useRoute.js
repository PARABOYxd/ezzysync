import { useEffect, useState } from 'react';

const read = () => {
  const [page, id, filter] = window.location.hash.replace(/^#\/?/, '').split('/');
  return { page, id: id || '', filter: filter || '' };
};

/** The open page lives in the address (#leads/<id>, #leads//<filter>), so refresh and the Back button work. */
export function useRoute() {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const update = () => setRoute(read());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return route;
}

export const goTo = (path) => { window.location.hash = path; };
