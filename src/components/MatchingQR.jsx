import React from 'react';
import { Link } from 'react-router-dom';
import QRPage from './QRPage';

const matchingLink = 'https://italiantechclubnyc.com/cofounder-matching';

const MatchingQR = () => (
  <QRPage
    title="Find your co-founder"
    lead="Point your camera at the code to join the Italian Tech Club co-founder matching."
    link={matchingLink}
    share={{
      title: 'Find Your Co-Founder — Italian Tech Club NYC',
      text: 'Looking for a co-founder? Join the Italian Tech Club co-founder matching!',
    }}
    action={<Link to="/cofounder-matching" className="btn-ink">Create your profile</Link>}
  />
);

export default MatchingQR;
