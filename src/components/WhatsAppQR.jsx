import React from 'react';
import QRPage from './QRPage';

const whatsappLink = 'https://chat.whatsapp.com/CllWSRvWX49GbLT7dGlSTm?mode=gi_t';

const WhatsAppQR = () => (
  <QRPage
    title="Join our WhatsApp"
    lead="Point your camera at the code to join the Italian Tech Club community."
    link={whatsappLink}
    share={{ title: 'Join Italian Tech Club WhatsApp', text: 'Join our WhatsApp community!' }}
    action={<a href={whatsappLink} className="btn-ink">Join the group</a>}
  />
);

export default WhatsAppQR;
