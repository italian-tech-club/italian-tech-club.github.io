import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Share2 } from 'lucide-react';
import Page from './Page';

// A code to hold up at an event: the code is as big as the screen allows, and
// the same link is one tap away for whoever opens the page on their own phone.
const QRPage = ({ title, lead, link, share, action }) => {
  const [copied, setCopied] = useState(false);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ ...share, url: link });
      } catch (err) {
        console.error('Error sharing:', err);
      }
    } else {
      copyToClipboard();
    }
  };

  return (
    <Page footer={false}>
      <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <div className="gingham !p-6 sm:!p-10">
          <div className="bg-white p-4 sm:p-6">
            <QRCodeSVG
              value={link}
              size={480}
              level="H"
              marginSize={2}
              title={title}
              imageSettings={{ src: '/favicon.png', height: 96, width: 96, excavate: true }}
              className="h-auto w-full"
            />
          </div>
        </div>
        <div>
          <h1 className="type-poster text-6xl md:text-8xl">{title}</h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed">{lead}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            {action}
            <button type="button" onClick={handleShare} className="btn-line">
              {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
              {copied ? 'Copied' : 'Share the link'}
            </button>
          </div>
        </div>
      </div>
    </Page>
  );
};

export default QRPage;
