/**
 * HTTP handlers for brand advertising (services/brandAdverts.ts holds the rules). Module: marketing.
 * - Public: GET /api/content/brand-options (prices and full times) and POST /api/content/brand-enquiries (a form with
 *   `details`, the answers as JSON, and an optional `picture`; a few per address an hour), and
 *   GET /api/content/brand-pictures: the adverts that run now. The CDN keeps it a minute, and at most one more while it
 *   fetches a fresh copy, so a start, a pause or an end reaches shoppers within about two minutes.
 *   POST /api/content/brand-pictures/:id/seen and /opened add one to that day's totals (services/brandCounts.ts).
 * - Marketing (marketplace:manage): /api/admin/marketplace/brands, /brand-campaigns and /brand-enquiries; approving and
 *   sending back, and saving the prices (/brand-settings), are the Super Admin's alone (routes/adminRoutes.ts).
 * - Finance: /api/admin/finance/brand-payments.
 * Who acted always comes from the signed-in session, never from the request.
 */
import type { Request, Response } from 'express';
import { sharedCache } from '../middleware/cache.js';
import { HttpError } from '../middleware/errors.js';
import * as service from '../services/brandAdverts.js';
import { campaignResults, countPicture, type CountKind } from '../services/brandCounts.js';
import { brandSettings, requestOptions, saveBrandSettings } from '../services/brandSettings.js';
import { discardUpload, storeUpload } from '../services/uploadedFiles.js';
import { checkUpload, UploadRejected } from '../services/uploadSecurity.js';

const id = (req: Request) => String(req.params.id);

export const brandController = {
  enquire: async (req: Request, res: Response) => {
    let details: unknown;
    try { details = JSON.parse(String(req.body?.details)); } catch { throw new HttpError(400, "This form couldn't be read. Please refresh the page and try again."); }
    // The details first: a picture is only checked and stored for a request that is in order.
    const fields = await service.readEnquiry(details);
    if (fields) {
      const checked = req.file && await checkUpload(req, req.file, 'brand-picture');
      const picture = checked && await storeUpload(req, checked, { owner: { kind: 'brand', id: 'requests' }, folder: 'greenfarm/brand-requests', delivery: 'public' }).catch((error: unknown) => {
        if (error instanceof UploadRejected && error.reason === 'quota-exceeded') throw new HttpError(503, "We can't take pictures right now. Remove the picture and send your request without it.");
        throw error;
      });
      await service.keepEnquiry(fields, picture).catch(async (error: unknown) => { await discardUpload(picture?.publicId, 'public'); throw error; });
    }
    res.status(201).json({ message: 'Thank you. We have your request and will contact you.' });
  },
  pictures: async (_req: Request, res: Response) => {
    const pictures = await service.runningPictures();
    sharedCache(res, 60, 60);
    res.json({ pictures });
  },
  // The same empty answer whether it counted or not.
  count: (kind: CountKind) => async (req: Request, res: Response) => { await countPicture(id(req), kind, req.body, req.get('user-agent')); res.status(204).end(); },
  options: async (_req: Request, res: Response) => { res.json(await requestOptions()); },
  settings: async (_req: Request, res: Response) => { res.json({ settings: await brandSettings() }); },
  saveSettings: async (req: Request, res: Response) => { res.json({ message: 'Prices saved', settings: await saveBrandSettings(req.body, req.admin) }); },
  enquiries: async (_req: Request, res: Response) => { res.json({ enquiries: await service.enquiries() }); },
  setEnquiry: async (req: Request, res: Response) => { res.json({ message: 'Request updated', enquiry: await service.setEnquiryStatus(id(req), req.body, req.admin) }); },

  brands: async (_req: Request, res: Response) => { res.json({ brands: await service.brands() }); },
  createBrand: async (req: Request, res: Response) => { res.status(201).json({ message: 'Brand added', brand: await service.createBrand(req.body, req.admin) }); },
  updateBrand: async (req: Request, res: Response) => { res.json({ message: 'Brand saved', brand: await service.updateBrand(id(req), req.body, req.admin) }); },
  setBrandStatus: async (req: Request, res: Response) => { res.json({ message: 'Brand updated', brand: await service.setBrandStatus(id(req), req.body, req.admin) }); },

  campaigns: async (_req: Request, res: Response) => { res.json({ campaigns: await service.campaigns() }); },
  results: async (req: Request, res: Response) => { res.json(await campaignResults(id(req))); },
  createCampaign: async (req: Request, res: Response) => { res.status(201).json({ message: 'Saved as a draft', campaign: await service.createCampaign(req.body, req.admin) }); },
  updateCampaign: async (req: Request, res: Response) => { res.json({ message: 'Campaign saved', campaign: await service.updateCampaign(id(req), req.body, req.admin) }); },
  submit: async (req: Request, res: Response) => { res.json({ message: 'Sent for approval', campaign: await service.submitCampaign(id(req), req.admin) }); },
  approve: async (req: Request, res: Response) => { res.json({ message: 'Advert approved', campaign: await service.approveCampaign(id(req), req.admin) }); },
  sendBack: async (req: Request, res: Response) => { res.json({ message: 'Sent back for changes', campaign: await service.sendBackCampaign(id(req), req.body, req.admin) }); },
  reopen: async (req: Request, res: Response) => { res.json({ message: 'Back to draft', campaign: await service.reopenCampaign(id(req), req.admin) }); },
  pause: async (req: Request, res: Response) => { res.json({ message: 'Campaign paused', campaign: await service.pauseCampaign(id(req), req.admin) }); },
  move: async (req: Request, res: Response) => { res.json({ message: 'New start saved', campaign: await service.moveCampaign(id(req), req.body, req.admin) }); },
  resume: async (req: Request, res: Response) => { res.json({ message: 'Campaign resumed', campaign: await service.resumeCampaign(id(req), req.admin) }); },
  cancel: async (req: Request, res: Response) => { res.json({ message: 'Campaign cancelled', campaign: await service.cancelCampaign(id(req), req.body, req.admin) }); },

  payments: async (_req: Request, res: Response) => { res.json({ campaigns: await service.brandPayments() }); },
  confirmPayment: async (req: Request, res: Response) => { res.json({ message: 'Payment confirmed', campaign: await service.confirmPayment(id(req), req.body, req.admin) }); },
  undoPayment: async (req: Request, res: Response) => { res.json({ message: 'Confirmation undone', campaign: await service.undoPayment(id(req), req.body, req.admin) }); },
};
