import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UsersService } from '@modules/identity/services/users.service';
import {
  AmbassadorApprovedEventPayload,
  AmbassadorRegisteredEventPayload,
  BookingLifecycleEventPayload,
  DomainEvents,
  ListingFlaggedEventPayload,
  ListingModerationEventPayload,
  ProviderRejectedEventPayload,
  ProviderVerificationEventPayload,
  ReferralAttributedEventPayload,
  ReferralMilestoneAchievedEventPayload,
  ReferralRejectedEventPayload,
  VerificationDocumentReviewedEventPayload,
} from '@common/events/domain-events';
import { NotificationsService } from '../services/notifications.service';
import { NotificationType } from '../enums/notification-type.enum';

interface EmailContent {
  subject: string;
  body: string;
}

/**
 * The listener side of the domain-event bus Booking/Identity/Catalog emit
 * into after their own transactions resolve (see each emit call site's own
 * doc comments). Never imports BookingModule -- every payload already
 * carries the recipient id plus whatever display text (a listing title, a
 * business name) the emitting call site had on hand; the only lookup this
 * class does itself is resolving a recipient's email via Identity's own
 * exported UsersService, for the subset of events worth emailing.
 *
 * NotificationType is coarser than these domain event names in a couple of
 * places (no separate "dispute resolved" or per-outcome extension types) --
 * intentional, since adding either would need a migration for the native
 * Postgres enum column backing Notification.type for a purely cosmetic
 * distinction. The event payload itself still carries the real specifics
 * (reason, finalDeductionMinor, requestedEndsAt) for the frontend to render.
 */
@Injectable()
export class DomainEventsListener {
  private readonly logger = new Logger(DomainEventsListener.name);

  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly usersService: UsersService,
  ) {}

  @OnEvent(DomainEvents.BookingCreated)
  async onBookingCreated(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_CREATED, payload, {
      subject: `New booking request — ${payload.listingTitle}`,
      body: `You've received a new booking request for "${payload.listingTitle}". Log in to your Rently dashboard to approve or decline it.`,
    });
  }

  @OnEvent(DomainEvents.BookingApproved)
  async onBookingApproved(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_APPROVED, payload, {
      subject: `Booking approved — ${payload.listingTitle}`,
      body: `Good news — your booking for "${payload.listingTitle}" has been approved. Log in to Rently for pickup details.`,
    });
  }

  @OnEvent(DomainEvents.BookingDeclined)
  async onBookingDeclined(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_DECLINED, payload, {
      subject: `Booking declined — ${payload.listingTitle}`,
      body: `Unfortunately, your booking request for "${payload.listingTitle}" was declined.${this.reasonSuffix(payload.reason)}`,
    });
  }

  @OnEvent(DomainEvents.BookingCancelled)
  async onBookingCancelled(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_CANCELLED, payload, {
      subject: `Booking cancelled — ${payload.listingTitle}`,
      body: `The booking for "${payload.listingTitle}" has been cancelled.${this.reasonSuffix(payload.reason)}`,
    });
  }

  @OnEvent(DomainEvents.BookingHandedOver)
  async onBookingHandedOver(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_HANDED_OVER, payload);
  }

  @OnEvent(DomainEvents.BookingReturned)
  async onBookingReturned(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_RETURNED, payload);
  }

  @OnEvent(DomainEvents.BookingDepositReleased)
  async onBookingDepositReleased(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_DEPOSIT_RELEASED, payload);
  }

  @OnEvent(DomainEvents.BookingDisputed)
  async onBookingDisputed(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_DISPUTED, payload, {
      subject: `A dispute was opened — ${payload.listingTitle}`,
      body: `The provider reported an issue with your rental of "${payload.listingTitle}" and opened a dispute. Log in to Rently to see the details and respond.`,
    });
  }

  @OnEvent(DomainEvents.BookingDisputeResolved)
  async onBookingDisputeResolved(payload: BookingLifecycleEventPayload) {
    const deduction = payload.finalDeductionMinor ?? 0;
    const deductionLine =
      deduction > 0
        ? `₦${(deduction / 100).toLocaleString()} was deducted from your deposit.`
        : 'Your full deposit was released — no deduction.';
    await this.deliver(payload.recipientId, NotificationType.BOOKING_DISPUTED, payload, {
      subject: `Dispute resolved — ${payload.listingTitle}`,
      body: `The dispute over your rental of "${payload.listingTitle}" has been resolved. ${deductionLine}`,
    });
  }

  @OnEvent(DomainEvents.BookingExtensionRequested)
  async onBookingExtensionRequested(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_EXTENSION_REQUESTED, payload, {
      subject: `Extension requested — ${payload.listingTitle}`,
      body: `The renter of "${payload.listingTitle}" has requested to extend their rental${payload.requestedEndsAt ? ` to ${new Date(payload.requestedEndsAt).toLocaleString()}` : ''}. Log in to Rently to approve or decline it.`,
    });
  }

  @OnEvent(DomainEvents.BookingExtensionApproved)
  async onBookingExtensionApproved(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_EXTENSION_RESOLVED, payload, {
      subject: `Extension approved — ${payload.listingTitle}`,
      body: `Your request to extend "${payload.listingTitle}"${payload.requestedEndsAt ? ` to ${new Date(payload.requestedEndsAt).toLocaleString()}` : ''} was approved.`,
    });
  }

  @OnEvent(DomainEvents.BookingExtensionDeclined)
  async onBookingExtensionDeclined(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_EXTENSION_RESOLVED, payload, {
      subject: `Extension declined — ${payload.listingTitle}`,
      body: `Your request to extend "${payload.listingTitle}" was declined.${this.reasonSuffix(payload.reason)}`,
    });
  }

  @OnEvent(DomainEvents.BookingExtensionCancelled)
  async onBookingExtensionCancelled(payload: BookingLifecycleEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.BOOKING_EXTENSION_RESOLVED, payload);
  }

  @OnEvent(DomainEvents.ProviderVerified)
  async onProviderVerified(payload: ProviderVerificationEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.PROVIDER_VERIFIED, payload, {
      subject: 'Your provider account is verified',
      body: `Congratulations${payload.businessName ? `, ${payload.businessName}` : ''} — your provider account has been verified. You can now start listing on Rently.`,
    });
  }

  @OnEvent(DomainEvents.ProviderRejected)
  async onProviderRejected(payload: ProviderRejectedEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.PROVIDER_REJECTED, payload, {
      subject: 'Your provider verification was not approved',
      body: `Your provider verification could not be approved. Reason: ${payload.reason}. You can update your details and resubmit.`,
    });
  }

  @OnEvent(DomainEvents.ListingApproved)
  async onListingApproved(payload: ListingModerationEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.LISTING_APPROVED, payload, {
      subject: `Listing approved — ${payload.listingTitle}`,
      body: `Your listing "${payload.listingTitle}" is now live and bookable on Rently.`,
    });
  }

  @OnEvent(DomainEvents.ListingRejected)
  async onListingRejected(payload: ListingModerationEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.LISTING_REJECTED, payload, {
      subject: `Listing rejected — ${payload.listingTitle}`,
      body: `Your listing "${payload.listingTitle}" was not approved.${this.reasonSuffix(payload.reason)} Log in to Rently to review and resubmit it.`,
    });
  }

  @OnEvent(DomainEvents.ListingSubmitted)
  async onListingSubmitted(payload: ListingModerationEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.LISTING_SUBMITTED, payload, {
      subject: `Listing submitted for review — ${payload.listingTitle}`,
      body: `Your listing "${payload.listingTitle}" has been submitted and is awaiting review. We'll let you know as soon as it's decided.`,
    });
  }

  @OnEvent(DomainEvents.ListingChangesRequested)
  async onListingChangesRequested(payload: ListingModerationEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.LISTING_CHANGES_REQUESTED, payload, {
      subject: `Changes requested — ${payload.listingTitle}`,
      body: `Your listing "${payload.listingTitle}" needs a few changes before it can go live.${this.reasonSuffix(payload.reason)} Log in to Rently to update and resubmit it.`,
    });
  }

  @OnEvent(DomainEvents.ListingFlagged)
  async onListingFlagged(payload: ListingFlaggedEventPayload) {
    const what = payload.scope === 'image' ? 'A photo on your listing' : 'Your listing';
    await this.deliver(payload.recipientId, NotificationType.LISTING_FLAGGED, payload, {
      subject: `${payload.scope === 'image' ? 'Photo' : 'Listing'} flagged — ${payload.listingTitle}`,
      body: `${what} "${payload.listingTitle}" was flagged by an admin.${this.reasonSuffix(payload.reason)} Log in to Rently to review and fix it.`,
    });
  }

  @OnEvent(DomainEvents.VerificationDocumentReviewed)
  async onVerificationDocumentReviewed(payload: VerificationDocumentReviewedEventPayload) {
    await this.deliver(
      payload.recipientId,
      NotificationType.VERIFICATION_DOCUMENT_REVIEWED,
      payload,
    );
  }

  @OnEvent(DomainEvents.AmbassadorRegistered)
  async onAmbassadorRegistered(payload: AmbassadorRegisteredEventPayload) {
    // Fires for every signup now, not just an explicit "join" click —
    // copy must not describe an application/review step that no longer
    // exists for getting the link itself; review still gates the public
    // leaderboard, which AmbassadorApproved covers separately.
    await this.deliver(payload.recipientId, NotificationType.AMBASSADOR_REGISTERED, payload, {
      subject: 'Your Rently referral link is ready',
      body: "You now have your own Rently referral link — share it to earn points as your referrals register, verify, and list. We review new Ambassadors before they appear on the public leaderboard, and we'll let you know the moment you're approved.",
    });
  }

  @OnEvent(DomainEvents.AmbassadorApproved)
  async onAmbassadorApproved(payload: AmbassadorApprovedEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.AMBASSADOR_APPROVED, payload, {
      subject: "You're an approved Rently Referral Ambassador",
      body: "You're now approved and visible on the public leaderboard — keep sharing your referral link to climb it.",
    });
  }

  @OnEvent(DomainEvents.ReferralAttributed)
  async onReferralAttributed(payload: ReferralAttributedEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.REFERRAL_ATTRIBUTED, payload, {
      subject: 'A new referral signed up',
      body: "Someone just signed up to Rently through your referral link. We'll notify you as they hit each onboarding milestone.",
    });
  }

  @OnEvent(DomainEvents.ReferralMilestoneAchieved)
  async onReferralMilestoneAchieved(payload: ReferralMilestoneAchievedEventPayload) {
    const milestoneLabel: Record<string, string> = {
      provider_registered: 'registered as a Rental Partner',
      provider_verified: 'completed verification',
      listing_approved: 'got their first listing approved',
      first_genuine_inquiry: 'received their first booking inquiry',
    };
    const what = milestoneLabel[payload.milestoneType] ?? 'hit a new milestone';
    await this.deliver(payload.recipientId, NotificationType.REFERRAL_MILESTONE_ACHIEVED, payload, {
      subject: 'One of your referrals hit a milestone',
      body: `One of your referrals just ${what}. Check your Ambassador dashboard for the details.`,
    });
  }

  @OnEvent(DomainEvents.ReferralRejected)
  async onReferralRejected(payload: ReferralRejectedEventPayload) {
    await this.deliver(payload.recipientId, NotificationType.REFERRAL_REJECTED, payload, {
      subject: 'A referral was not counted',
      body: `One of your referrals could not be counted.${this.reasonSuffix(payload.reason)}`,
    });
  }

  private reasonSuffix(reason?: string | null): string {
    return reason ? ` Reason: ${reason}` : '';
  }

  /**
   * Always writes the in-app row; additionally emails when `email` is
   * given AND the recipient has an address on file (phone-only accounts
   * just get the in-app notification). Never throws -- a listener running
   * detached from EventEmitter2's synchronous emit() would otherwise
   * surface as an unhandled rejection instead of a normal log line.
   */
  private async deliver(
    recipientId: string,
    type: NotificationType,
    payload: object,
    email?: EmailContent,
  ): Promise<void> {
    const record = payload as Record<string, unknown>;
    try {
      await this.notificationsService.notifyInApp(recipientId, type, record);
      if (!email) return;
      const user = await this.usersService.getById(recipientId).catch(() => null);
      if (user?.email) {
        await this.notificationsService.notifyEmail(
          recipientId,
          user.email,
          type,
          record,
          email.subject,
          email.body,
        );
      }
    } catch (err) {
      this.logger.error(
        `Failed to deliver ${type} notification to ${recipientId}: ${(err as Error).message}`,
      );
    }
  }
}
