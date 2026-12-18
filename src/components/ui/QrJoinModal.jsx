import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, QrCode, ArrowsClockwise } from '@phosphor-icons/react';
import { rotateJoinCode } from '../../services/competitionService';
import { Modal } from './Modal';
import { Button } from './Button';

export function QrJoinModal({
  open,
  onClose,
  competition = null,
  competitionTitle,
  canRotate = false,
  onCodeRotated,
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateError, setRotateError] = useState('');
  const [rotateInfo, setRotateInfo] = useState('');
  const [localCode, setLocalCode] = useState(competition?.join_code || '');

  useEffect(() => {
    setLocalCode(competition?.join_code || '');
    setRotateError('');
    setRotateInfo('');
  }, [competition?.id, competition?.join_code, open]);

  const effectiveCode = localCode || competition?.join_code || '';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://example.com';
  const joinUrl = effectiveCode
    ? `${origin}/buzz?code=${encodeURIComponent(effectiveCode)}`
    : `${origin}/buzz`;

  const handleCopy = async (value, which) => {
    try {
      await navigator.clipboard.writeText(value);
      if (which === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch {
      // Clipboard blocked
    }
  };

  const handleRotate = async () => {
    if (!competition?.id || rotating) return;
    setRotating(true);
    setRotateError('');
    setRotateInfo('');
    try {
      const res = await rotateJoinCode(competition.id);
      if (res?.join_code) {
        setLocalCode(res.join_code);
        setRotateInfo('New unique QR, link, and join code generated. Previous QR links are invalidated.');
        onCodeRotated?.(res.join_code);
      }
    } catch (err) {
      setRotateError(
        err.message || 'Could not generate new code. Run migration 006 in Supabase SQL Editor.'
      );
    } finally {
      setRotating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Team Buzzer Access QR"
      subtitle={competition?.title || competitionTitle || 'Scan from any participant mobile browser'}
      maxWidth="max-w-md"
    >
      <div className="flex flex-col items-center text-center">
        <div className="p-5 bg-white border-2 border-gold/60 rounded-2xl shadow-xs">
          <QRCodeSVG value={joinUrl} size={220} bgColor="#FFFFFF" fgColor="#17243A" level="M" />
        </div>

        <div className="mt-4 flex items-center gap-2 text-xs uppercase tracking-wider font-semibold text-burgundy">
          <QrCode size={16} />
          <span>
            {effectiveCode ? 'Unique Competition Access Link' : 'No App Installation Required'}
          </span>
        </div>

        {effectiveCode && (
          <div className="mt-3 w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-navy text-ivory border border-gold/40">
            <div className="text-left">
              <p className="text-[10px] uppercase tracking-wider text-parchment/70">Join Code</p>
              <code className="font-mono text-lg font-bold tracking-[0.2em] text-gold">
                {effectiveCode}
              </code>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="bg-white/10! text-ivory! border-gold/40! hover:bg-white/20!"
              onClick={() => handleCopy(effectiveCode, 'code')}
            >
              {copiedCode ? <Check size={14} /> : <Copy size={14} />}
              {copiedCode ? 'Copied' : 'Copy Code'}
            </Button>
          </div>
        )}

        <p className="mt-3 text-sm text-slate">
          Teams scan this QR code or open the link below, then enter their{' '}
          <strong className="text-navy">Team Name</strong> and unique{' '}
          <strong className="text-navy">6-Digit PIN</strong>.
        </p>

        <div className="mt-3 w-full flex items-center gap-2 p-2.5 rounded-lg bg-parchment border border-gold/30">
          <code className="flex-1 text-xs text-navy truncate text-left">{joinUrl}</code>
          <Button size="sm" variant="navy" onClick={() => handleCopy(joinUrl, 'link')}>
            {copiedLink ? <Check size={14} /> : <Copy size={14} />}
            {copiedLink ? 'Copied' : 'Copy'}
          </Button>
        </div>

        {rotateInfo && (
          <div className="mt-3 w-full p-2.5 rounded-lg bg-success/10 border border-success/30 text-success text-xs text-left">
            {rotateInfo}
          </div>
        )}
        {rotateError && (
          <div className="mt-3 w-full p-2.5 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs text-left">
            {rotateError}
          </div>
        )}

        {canRotate && competition?.id && (
          <div className="mt-4 w-full pt-3 border-t border-parchment-dark flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate text-left">
              Invalidate old links & issue a fresh QR anytime.
            </span>
            <Button size="sm" variant="outline" disabled={rotating} onClick={handleRotate}>
              <ArrowsClockwise size={14} className={rotating ? 'animate-spin' : ''} />
              {rotating ? 'Generating…' : 'New QR & Code'}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
