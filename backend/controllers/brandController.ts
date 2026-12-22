/**
 * HTTP handlers for brand advertising (services/brandAdverts.ts holds the rules). Module: marketing.
 * - Public: POST /api/content/brand-enquiries (a few per address an hour).
 * - Marketing (marketplace:manage): /api/admin/marketplace/brands, /brand-campaigns and /brand-enquiries; approving and
 *   sending back are the Super Admin's alone (routes/adminRoutes.ts).
 * - Finance: /api/admin/finance/brand-payments.
 * Who acted always comes from the signed-in session, never from the request.
 */
import type { Request, Response } from 'express';
import * as service from '../services/brandAdverts.js';

const id = (req: Request) => String(req.params.id);

export const brandController = {
  enquire: async (req: Request, res: Response) => {
    await service.sendEnquiry(req.body);
    res.status(201).json({ message: 'Thank you. We have your request and will contact you.' });
  },
  enquiries: async (_req: Request, res: Response) => { res.json({ enquiries: await service.enquiries() }); },
  setEnquiry: async (req: Request, res: Response) => { res.json({ message: 'Request updated', enquiry: await service.setEnquiryStatus(id(req), req.body, req.admin) }); },

  brands: async (_req: Request, res: Response) => { res.json({ brands: await service.brands() }); },
  createBrand: async (req: Request, res: Response) => { res.status(201).json({ message: 'Brand added', brand: await service.createBrand(req.body, req.admin) }); },
  updateBrand: async (req: Request, res: Response) => { res.json({ message: 'Brand saved', brand: await service.updateBrand(id(req), req.body, req.admin) }); },
  setBrandStatus: async (req: Request, res: Response) => { res.json({ message: 'Brand updated', brand: await service.setBrandStatus(id(req), req.body, req.admin) }); },

  campaigns: async (_req: Request, res: Response) => { res.json({ campaigns: await service.campaigns() }); },
  createCampaign: async (req: Request, res: Response) => { res.status(201).json({ message: 'Saved as a draft', campaign: await service.createCampaign(req.body, req.admin) }); },
  updateCampaign: async (req: Request, res: Response) => { res.json({ message: 'Campaign saved', campaign: await service.updateCampaign(id(req), req.body, req.admin) }); },
  submit: async (req: Request, res: Response) => { res.json({ message: 'Sent for approval', campaign: await service.submitCampaign(id(req), req.admin) }); },
  approve: async (req: Request, res: Response) => { res.json({ message: 'Advert approved', campaign: await service.approveCampaign(id(req), req.admin) }); },
  sendBack: async (req: Request, res: Response) => { res.json({ message: 'Sent back for changes', campaign: await service.sendBackCampaign(id(req), req.body, req.admin) }); },
  reopen: async (req: Request, res: Response) => { res.json({ message: 'Back to draft', campaign: await service.reopenCampaign(id(req), req.admin) }); },
  pause: async (req: Request, res: Response) => { res.json({ message: 'Campaign paused', campaign: await service.pauseCampaign(id(req), req.admin) }); },
  resume: async (req: Request, res: Response) => { res.json({ message: 'Campaign resumed', campaign: await service.resumeCampaign(id(req), req.admin) }); },
  cancel: async (req: Request, res: Response) => { res.json({ message: 'Campaign cancelled', campaign: await service.cancelCampaign(id(req), req.body, req.admin) }); },

  payments: async (_req: Request, res: Response) => { res.json({ campaigns: await service.brandPayments() }); },
  confirmPayment: async (req: Request, res: Response) => { res.json({ message: 'Payment confirmed', campaign: await service.confirmPayment(id(req), req.body, req.admin) }); },
  undoPayment: async (req: Request, res: Response) => { res.json({ message: 'Confirmation undone', campaign: await service.undoPayment(id(req), req.body, req.admin) }); },
};
