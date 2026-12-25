/**
 * HTTP handlers for brand advertising (services/brandAdverts.ts holds the rules). Module: marketing.
 * - Public: GET /api/content/brand-options (packages and full times) and POST /api/content/brand-enquiries (a form with
 *   `details`, the answers as JSON, and `picture` (wide) and `phonePicture`; a few per address an hour), and
 *   GET /api/content/brand-pictures: the adverts that run now. The CDN keeps it a minute, and at most one more while it
 *   fetches a fresh copy, so a start, a pause or an end reaches shoppers within about two minutes.
 *   POST /api/content/brand-pictures/:id/seen and /opened add one to that day's totals (services/brandCounts.ts).
 *   POST /api/content/brand-pay, /start and /renew: a brand's private payment page (services/brandPay.ts). The code from
 *   its link comes in the body; never cached.
 *   POST /api/content/brand-results: its private results page, in the same way (services/brandResults.ts).
 * - Marketing (marketplace:manage): /api/admin/marketplace/brands, /brand-campaigns and /brand-enquiries; approving and
 *   sending back, and saving the packages (/brand-settings), are the Super Admin's alone (routes/adminRoutes.ts).
 * - Finance: /api/admin/finance/brand-payments.
 * Who acted always comes from the signed-in session, never from the request.
 */
import type { Request, Response } from 'express';
import { sharedCache } from '../middleware/cache.js';
import { HttpError } from '../middleware/errors.js';
import * as service from '../services/brandAdverts.js';
import { campaignResults, countPicture, type CountKind } from '../services/brandCounts.js';
import { deleteBrand, deleteCampaign, deleteEnquiry, restoreCampaign } from '../services/advertDeletion.js';
import { brandEmailsOn, payLink } from '../services/brandEmails.js';
import { payView, renewAdvert, resendLink, startPay } from '../services/brandPay.js';
import { replaceResultsLink, resultsView, sendResultsLink } from '../services/brandResults.js';
import { brandSettings, requestOptions, saveBrandSettings } from '../services/brandSettings.js';
import { discardUpload, storeUpload } from '../services/uploadedFiles.js';
import { checkUpload, UploadRejected } from '../services/uploadSecurity.js';

const id = (req: Request) => String(req.params.id);
/** For staff: the brand's private link, and whether it was emailed or has to be sent by hand. */
const linkFor = (campaign: { _id: unknown }) => ({ link: payLink(campaign._id), emailed: brandEmailsOn() });

export const brandController = {
  enquire: async (req: Request, res: Response) => {
    let details: unknown;
    try { details = JSON.parse(String(req.body?.details)); } catch { throw new HttpError(400, "This form couldn't be read. Please refresh the page and try again."); }
    // The details first: a picture is only checked and stored for a request that is in order.
    const sent = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>, files = [sent.picture?.[0], sent.phonePicture?.[0]];
    const fields = await service.readEnquiry(details, files.some(Boolean));
    if (fields) {
      // Both are checked before the first is stored.
      const checked = [];
      for (const file of files) checked.push(file && await checkUpload(req, file, 'brand-picture'));
      const stored: { url?: string | undefined; publicId: string }[] = [], kept: (typeof stored[number] | undefined)[] = [];
      try {
        for (const picture of checked) {
          const saved = picture && await storeUpload(req, picture, { owner: { kind: 'brand', id: 'requests' }, folder: 'greenfarm/brand-requests', delivery: 'public' });
          if (saved) stored.push(saved);
          kept.push(saved);
        }
        await service.keepEnquiry(fields, kept[0], kept[1]);
      } catch (error) {
        for (const { publicId } of stored) await discardUpload(publicId, 'public');
        if (error instanceof UploadRejected && error.reason === 'quota-exceeded') throw new HttpError(503, "We can't take pictures right now. Please try again tomorrow, or call us.");
        throw error;
      }
    }
    res.status(201).json({ message: 'Thank you. We have your request and will email you.' });
  },
  pictures: async (_req: Request, res: Response) => {
    const pictures = await service.runningPictures();
    sharedCache(res, 60, 60);
    res.json({ pictures });
  },
  // The same empty answer whether it counted or not.
  count: (kind: CountKind) => async (req: Request, res: Response) => { await countPicture(id(req), kind, req.body, req.get('user-agent')); res.status(204).end(); },
  options: async (_req: Request, res: Response) => { res.json(await requestOptions()); },
  payView: async (req: Request, res: Response) => { res.set('Cache-Control', 'no-store').json(await payView(req.body)); },
  startPay: async (req: Request, res: Response) => { res.set('Cache-Control', 'no-store').json(await startPay(req.body)); },
  renew: async (req: Request, res: Response) => { res.set('Cache-Control', 'no-store').json(await renewAdvert(req.body)); },
  resultsView: async (req: Request, res: Response) => { res.set('Cache-Control', 'no-store').json(await resultsView(req.body)); },
  settings: async (_req: Request, res: Response) => { res.json({ settings: await brandSettings() }); },
  saveSettings: async (req: Request, res: Response) => { res.json({ message: 'Packages saved', settings: await saveBrandSettings(req.body, req.admin) }); },
  enquiries: async (_req: Request, res: Response) => { res.json({ enquiries: await service.enquiries() }); },
  setEnquiry: async (req: Request, res: Response) => { res.json({ message: 'Request updated', enquiry: await service.setEnquiryStatus(id(req), req.body, req.admin) }); },
  approveEnquiry: async (req: Request, res: Response) => { const campaign = await service.approveEnquiry(id(req), req.body, req.admin); res.json({ message: 'Advert approved', campaign, ...linkFor(campaign) }); },
  sendBackEnquiry: async (req: Request, res: Response) => { res.json({ message: 'Sent back', enquiry: await service.sendBackEnquiry(id(req), req.body, req.admin), emailed: brandEmailsOn() }); },

  brands: async (_req: Request, res: Response) => { res.json({ brands: await service.brands() }); },
  createBrand: async (req: Request, res: Response) => { res.status(201).json({ message: 'Brand added', brand: await service.createBrand(req.body, req.admin) }); },
  updateBrand: async (req: Request, res: Response) => { res.json({ message: 'Brand saved', brand: await service.updateBrand(id(req), req.body, req.admin) }); },
  setBrandStatus: async (req: Request, res: Response) => { res.json({ message: 'Brand updated', brand: await service.setBrandStatus(id(req), req.body, req.admin) }); },

  campaigns: async (req: Request, res: Response) => { res.json({ campaigns: await service.campaigns(req.query.deleted === '1') }); },
  results: async (req: Request, res: Response) => { res.json(await campaignResults(id(req))); },
  createCampaign: async (req: Request, res: Response) => { res.status(201).json({ message: 'Saved as a draft', campaign: await service.createCampaign(req.body, req.admin) }); },
  updateCampaign: async (req: Request, res: Response) => { res.json({ message: 'Campaign saved', campaign: await service.updateCampaign(id(req), req.body, req.admin) }); },
  submit: async (req: Request, res: Response) => { res.json({ message: 'Sent for approval', campaign: await service.submitCampaign(id(req), req.admin) }); },
  approve: async (req: Request, res: Response) => { const campaign = await service.approveCampaign(id(req), req.admin); res.json({ message: 'Advert approved', campaign, ...(!campaign.payment && linkFor(campaign)) }); },
  // Emails the private payment link again and gives it to the staff member, to send another way.
  payLink: async (req: Request, res: Response) => { const campaign = await service.linkSent(id(req), req.admin, resendLink); res.json({ message: brandEmailsOn() ? 'Payment link sent' : 'Payment link ready', ...linkFor(campaign) }); },
  // The brand's results page: email its link again, or cancel the link and make a new one.
  resultsLink: async (req: Request, res: Response) => { const sent = await sendResultsLink(id(req), req.admin); res.json({ message: sent.emailed ? 'Results link sent' : 'Results link ready', ...sent }); },
  newResultsLink: async (req: Request, res: Response) => { res.json({ message: 'New link made. The old one no longer works.', ...await replaceResultsLink(id(req), req.admin) }); },
  sendBack: async (req: Request, res: Response) => { res.json({ message: 'Sent back for changes', campaign: await service.sendBackCampaign(id(req), req.body, req.admin) }); },
  reopen: async (req: Request, res: Response) => { res.json({ message: 'Back to draft', campaign: await service.reopenCampaign(id(req), req.admin) }); },
  pause: async (req: Request, res: Response) => { res.json({ message: 'Campaign paused', campaign: await service.pauseCampaign(id(req), req.admin) }); },
  move: async (req: Request, res: Response) => { res.json({ message: 'New start saved', campaign: await service.moveCampaign(id(req), req.body, req.admin) }); },
  resume: async (req: Request, res: Response) => { res.json({ message: 'Campaign resumed', campaign: await service.resumeCampaign(id(req), req.admin) }); },
  cancel: async (req: Request, res: Response) => { res.json({ message: 'Campaign cancelled', campaign: await service.cancelCampaign(id(req), req.body, req.admin) }); },
  // Deleting (Super Admin): what was ever paid only leaves the lists (services/advertDeletion.ts).
  deleteCampaign: async (req: Request, res: Response) => { const result = await deleteCampaign(id(req), req.admin); res.json({ message: result === 'erased' ? 'Campaign deleted for good' : 'Campaign deleted. You find it under Deleted.', result }); },
  restoreCampaign: async (req: Request, res: Response) => { await restoreCampaign(id(req), req.admin); res.json({ message: 'Campaign is back in the list' }); },
  deleteEnquiry: async (req: Request, res: Response) => { await deleteEnquiry(id(req), req.admin); res.json({ message: 'Request deleted for good' }); },
  deleteBrand: async (req: Request, res: Response) => { await deleteBrand(id(req), req.admin); res.json({ message: 'Brand deleted for good' }); },

  payments: async (_req: Request, res: Response) => { res.json({ campaigns: await service.brandPayments() }); },
  confirmPayment: async (req: Request, res: Response) => { res.json({ message: 'Payment confirmed', campaign: await service.confirmPayment(id(req), req.body, req.admin) }); },
  undoPayment: async (req: Request, res: Response) => { res.json({ message: 'Confirmation undone', campaign: await service.undoPayment(id(req), req.body, req.admin) }); },
};
