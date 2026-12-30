import React from 'react';
import Page from './Page';
import Events from './Events';

const AllEvents = () => (
  <Page
    tone="red"
    dish="pizza"
    title="Every night at the table"
    lead="Tech talks, aperitivi and dinners in New York, and Il Posto Fisso, our standing aperitivo, once a month."
  >
    <Events showAll />
  </Page>
);

export default AllEvents;
