/**
 * Test helpers for the seller onboarding redesign: valid section data, a Cloudinary stand-in, and fillApplication(),
 * which completes every step of an application through the real API (as the onboarding page does).
 * Used by tests/seller-application.test.ts, seller-review.test.ts and vendor-onboarding.test.ts.
 */
import { Writable } from 'node:stream';
import type { test } from 'node:test';
import type request from 'supertest';
import cloudinary from '../config/cloudinary.js';
import { agreementKeys } from '../config/sellerAgreements.js';

export const headers = { 'X-GreenFarm-Request': 'true' };
export const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(48, 1)]);
export const pdf = Buffer.from('%PDF-1.7\n% test document\n');

/** Valid data for every section, for a sole proprietor in Ho selling fruit (category slug "fruit"). */
export function sectionData(name = 'Volta Greens', slug = 'volta-greens') {
  return {
    account: { fullName: 'Ama Mensah', phone: '0241234567' },
    business: {
      name, slug, type: 'sole_proprietorship', description: 'Leafy greens and peppers grown near Ho.',
      registrationStatus: 'registered', registrationNumber: 'BN123456789', tin: 'P0012345678',
    },
    location: {
      country: 'GH', region: 'Volta', city: 'Ho', address: 'Plot 4, Bankoe Road', digitalAddress: 'vh-0123-4567', operationType: 'farm',
      pickupNotes: 'Call at the blue gate.', businessPhone: '+233 24 123 4567', whatsapp: '0241234567', businessEmail: 'sales@voltagreens.test',
    },
    categories: { primary: 'fruit', additional: [] as string[] },
    verification: { legalName: 'Ama Mensah', idType: 'ghana_card', idNumber: 'GHA-123456789-0' },
  };
}
export type SectionData = ReturnType<typeof sectionData>;

/** Stands in for Cloudinary: records each upload's options and each deletion. */
export function fakeCloudinary(t: { mock: typeof test.mock }) {
  const uploads: Record<string, unknown>[] = [];
  const deleted: string[] = [];
  t.mock.method(cloudinary, 'config', () => ({ cloud_name: 'test-only' }));
  t.mock.method(cloudinary.uploader, 'upload_stream', (...args: unknown[]) => {
    const options = args[0] as Record<string, unknown>;
    const done = args.at(-1) as (error: null, result: { public_id: string; secure_url: string }) => void;
    uploads.push(options);
    const publicId = `${options.folder}/${options.public_id ?? 'file'}-${uploads.length}`;
    return new Writable({
      write(_chunk, _encoding, callback) { callback(); },
      final(callback) { done(null, { public_id: publicId, secure_url: `https://res.example.test/${publicId}.png` }); callback(); },
    });
  });
  t.mock.method(cloudinary.uploader, 'destroy', async (publicId: string) => { deleted.push(publicId); return { result: 'ok' }; });
  return { uploads, deleted };
}

type Agent = ReturnType<typeof request.agent>;
export const save = (agent: Agent, section: string, data: unknown, complete = true) =>
  agent.put(`/api/vendors/application/sections/${section}`).set(headers).send({ data, complete });

/**
 * Completes every step: the five form sections, the ID upload (Cloudinary must be faked by the caller) and every
 * agreement. @returns the last response's application view.
 */
export async function fillApplication(agent: Agent, data: SectionData = sectionData()) {
  for (const section of ['account', 'business', 'location', 'categories', 'verification'] as const) {
    await save(agent, section, data[section]).expect(200);
  }
  await agent.post('/api/vendors/application/documents?kind=id-front').set(headers).attach('document', png, { filename: 'ghana-card.png', contentType: 'image/png' }).expect(201);
  const { body } = await save(agent, 'agreements', { accepted: agreementKeys }).expect(200);
  return body.application;
}
