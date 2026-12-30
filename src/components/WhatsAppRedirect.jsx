import { useEffect } from 'react';
import Page, { Notice } from './Page';

const WHATSAPP_URL = 'https://chat.whatsapp.com/CllWSRvWX49GbLT7dGlSTm?mode=gi_t';

const WhatsAppRedirect = () => {
  useEffect(() => {
    window.location.href = WHATSAPP_URL;
  }, []);

  return (
    <Page links={false} footer={false}>
      <Notice as="h1" title="Opening WhatsApp" actions={<a href={WHATSAPP_URL} className="btn-ink">Open it myself</a>}>
        If nothing happens in a few seconds, use the button.
      </Notice>
    </Page>
  );
};

export default WhatsAppRedirect;
