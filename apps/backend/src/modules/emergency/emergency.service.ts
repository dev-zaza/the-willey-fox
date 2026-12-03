import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { eq, and, or, count, gte, sql, inArray, ne, notInArray } from 'drizzle-orm';
import { DRIZZLE } from '../../database/database.module';
import type { DrizzleDB } from '../../database/database.module';
import { emergencyContacts, familyGroups, familyMembers, pins, sosAlerts, users } from '../../database/schema';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { AddContactDto } from './dto/add-contact.dto';
import { TriggerSosDto } from './dto/trigger-sos.dto';

@Injectable()
export class EmergencyService {
  private readonly logger = new Logger(EmergencyService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly notificationsService: NotificationsService,
    private readonly settingsService: SettingsService,
  ) {}

  // ─── Emergency Contacts ───────────────────────────────────────────────

  private async enrichContactRow(
    row: {
      id: string;
      status: string;
      isPrimarySos: boolean | null;
      acceptedAt: Date | null;
      createdAt: Date;
      userId: string;
      contactUserId: string;
    },
    viewerUserId: string,
  ) {
    const otherUserId = row.userId === viewerUserId ? row.contactUserId : row.userId;
    const [otherUser] = await this.db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, otherUserId))
      .limit(1);

    return {
      id: row.id,
      status: row.status,
      isPrimarySos: row.isPrimarySos,
      acceptedAt: row.acceptedAt,
      createdAt: row.createdAt,
      isRequester: row.userId === viewerUserId,
      contact: otherUser
        ? {
            id: otherUser.id,
            firstName: otherUser.firstName || 'Unknown',
            lastName: otherUser.lastName || '',
            email: otherUser.email,
            avatarUrl: otherUser.avatarUrl,
          }
        : null,
    };
  }

  async addContact(userId: string, dto: AddContactDto) {
    let contactUserId = dto.contactUserId;

    if (dto.contactEmail) {
      const [byEmail] = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, dto.contactEmail.trim().toLowerCase()))
        .limit(1);
      if (!byEmail) {
        throw new NotFoundException('No user found with that email. They must register first.');
      }
      contactUserId = byEmail.id;
    }

    if (!contactUserId) {
      throw new NotFoundException('Provide contactUserId or contactEmail');
    }

    if (userId === contactUserId) {
      throw new ForbiddenException('Cannot add yourself as an emergency contact');
    }

    // Enforce tier contact limit
    const [requester] = await this.db
      .select({ subscriptionTier: users.subscriptionTier })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const tierKey = requester?.subscriptionTier ?? 'free';
    const pricing = await this.settingsService.getPricingConfig();
    const liveTierLimit = (pricing.tierLimits as Record<string, { maxEmergencyContacts: number }>)[tierKey];
    const limit = liveTierLimit?.maxEmergencyContacts ?? 3;
    const [{ cnt }] = await this.db
      .select({ cnt: count() })
      .from(emergencyContacts)
      .where(and(eq(emergencyContacts.userId, userId), eq(emergencyContacts.status, 'accepted')));
    if (Number(cnt) >= limit) {
      throw new ForbiddenException(
        `Emergency contact limit reached (${limit} for ${tierKey} tier). Upgrade to add more.`,
      );
    }

    const [contactUser] = await this.db
      .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, contactUserId))
      .limit(1);

    if (!contactUser) {
      throw new NotFoundException('User not found');
    }

    // Check for existing relationship (either direction)
    const [existing] = await this.db
      .select({ id: emergencyContacts.id, status: emergencyContacts.status })
      .from(emergencyContacts)
      .where(
        or(
          and(
            eq(emergencyContacts.userId, userId),
            eq(emergencyContacts.contactUserId, contactUserId),
          ),
          and(
            eq(emergencyContacts.userId, contactUserId),
            eq(emergencyContacts.contactUserId, userId),
          ),
        ),
      )
      .limit(1);

    if (existing) {
      throw new ConflictException(`Emergency contact relationship already exists (status: ${existing.status})`);
    }

    const [contact] = await this.db
      .insert(emergencyContacts)
      .values({
        userId,
        contactUserId,
        status: 'pending',
      })
      .returning();

    const [requesterProfile] = await this.db
      .select({ firstName: users.firstName, lastName: users.lastName, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const requesterName =
      [requesterProfile?.firstName, requesterProfile?.lastName].filter(Boolean).join(' ').trim() || 'Someone';

    await this.notificationsService.notifyEmergencyContactRequest({
      contactUserId,
      contactId: contact.id,
      requesterName,
      requesterEmail: requesterProfile?.email,
    });

    this.logger.log(`Emergency contact request sent: ${userId} → ${contactUserId}`);
    return this.enrichContactRow(contact, userId);
  }

  async acceptContact(contactId: string, userId: string) {
    const [contact] = await this.db
      .select()
      .from(emergencyContacts)
      .where(
        and(
          eq(emergencyContacts.id, contactId),
          eq(emergencyContacts.contactUserId, userId),
          eq(emergencyContacts.status, 'pending'),
        ),
      )
      .limit(1);

    if (!contact) {
      throw new NotFoundException('Emergency contact request not found');
    }

    const [updated] = await this.db
      .update(emergencyContacts)
      .set({ status: 'accepted', acceptedAt: new Date(), updatedAt: new Date() })
      .where(eq(emergencyContacts.id, contactId))
      .returning();

    const [acceptor] = await this.db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const acceptorName = [acceptor?.firstName, acceptor?.lastName].filter(Boolean).join(' ').trim() || 'Your contact';

    await this.notificationsService.notifyEmergencyContactAccepted({
      requesterUserId: contact.userId,
      contactId,
      acceptorName,
    });

    this.logger.log(`Emergency contact ${contactId} accepted by ${userId}`);
    return this.enrichContactRow(updated, userId);
  }

  async declineContact(contactId: string, userId: string) {
    const [contact] = await this.db
      .select()
      .from(emergencyContacts)
      .where(
        and(
          eq(emergencyContacts.id, contactId),
          eq(emergencyContacts.contactUserId, userId),
          eq(emergencyContacts.status, 'pending'),
        ),
      )
      .limit(1);

    if (!contact) {
      throw new NotFoundException('Emergency contact request not found');
    }

    const [updated] = await this.db
      .update(emergencyContacts)
      .set({ status: 'declined', updatedAt: new Date() })
      .where(eq(emergencyContacts.id, contactId))
      .returning();

    this.logger.log(`Emergency contact ${contactId} declined by ${userId}`);
    return updated;
  }

  async removeContact(contactId: string, userId: string) {
    const [contact] = await this.db
      .select()
      .from(emergencyContacts)
      .where(
        and(
          eq(emergencyContacts.id, contactId),
          or(
            eq(emergencyContacts.userId, userId),
            eq(emergencyContacts.contactUserId, userId),
          ),
        ),
      )
      .limit(1);

    if (!contact) {
      throw new NotFoundException('Emergency contact not found');
    }

    await this.db
      .delete(emergencyContacts)
      .where(eq(emergencyContacts.id, contactId));

    this.logger.log(`Emergency contact ${contactId} removed by ${userId}`);
  }

  async listContacts(userId: string) {
    const rows = await this.db
      .select({
        id: emergencyContacts.id,
        status: emergencyContacts.status,
        isPrimarySos: emergencyContacts.isPrimarySos,
        acceptedAt: emergencyContacts.acceptedAt,
        createdAt: emergencyContacts.createdAt,
        userId: emergencyContacts.userId,
        contactUserId: emergencyContacts.contactUserId,
      })
      .from(emergencyContacts)
      .where(
        or(
          eq(emergencyContacts.userId, userId),
          eq(emergencyContacts.contactUserId, userId),
        ),
      );

    return Promise.all(rows.map((row) => this.enrichContactRow(row, userId)));
  }

  async setPrimaryContact(contactId: string, userId: string): Promise<{ message: string }> {
    // Verify the contact belongs to this user and is accepted
    const [contact] = await this.db
      .select({ id: emergencyContacts.id, status: emergencyContacts.status })
      .from(emergencyContacts)
      .where(
        and(
          eq(emergencyContacts.id, contactId),
          or(
            eq(emergencyContacts.userId, userId),
            eq(emergencyContacts.contactUserId, userId),
          ),
          eq(emergencyContacts.status, 'accepted'),
        ),
      )
      .limit(1);

    if (!contact) throw new NotFoundException('CONTACT_NOT_FOUND');

    // Clear any existing primary on all contacts for this user
    await this.db
      .update(emergencyContacts)
      .set({ isPrimarySos: false })
      .where(
        or(
          eq(emergencyContacts.userId, userId),
          eq(emergencyContacts.contactUserId, userId),
        ),
      );

    // Set the new primary
    await this.db
      .update(emergencyContacts)
      .set({ isPrimarySos: true })
      .where(eq(emergencyContacts.id, contactId));

    return { message: 'Primary SOS contact updated.' };
  }

  // ─── SOS Alerts ──────────────────────────────────────────────────────

  async triggerSos(userId: string, dto: TriggerSosDto) {
    // Rate limiting: max 3 SOS per 24h
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [{ recentCount }] = await this.db
      .select({ recentCount: count() })
      .from(sosAlerts)
      .where(and(eq(sosAlerts.userId, userId), gte(sosAlerts.createdAt, since24h)));
    if (Number(recentCount) >= 3) {
      throw new HttpException(
        { statusCode: 429, code: 'SOS_RATE_LIMIT_EXCEEDED', message: 'Maximum 3 SOS alerts per 24 hours.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Rate limiting: max 1 SOS per 5 min
    const since5min = new Date(Date.now() - 5 * 60 * 1000);
    const [{ recentMins }] = await this.db
      .select({ recentMins: count() })
      .from(sosAlerts)
      .where(and(eq(sosAlerts.userId, userId), gte(sosAlerts.createdAt, since5min)));
    if (Number(recentMins) >= 1) {
      throw new HttpException(
        { statusCode: 429, code: 'SOS_COOLDOWN_ACTIVE', message: 'Please wait 5 minutes between SOS alerts.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Insert SOS alert record
    const [alert] = await this.db
      .insert(sosAlerts)
      .values({
        userId,
        lat: dto.lat?.toString(),
        lng: dto.lng?.toString(),
        locationAddress: dto.locationAddress,
        message: dto.message,
      })
      .returning();

    // Fetch the user's accepted emergency contacts
    const contactRows = await this.db
      .select({ contactUserId: emergencyContacts.contactUserId, requesterUserId: emergencyContacts.userId })
      .from(emergencyContacts)
      .where(
        and(
          or(
            eq(emergencyContacts.userId, userId),
            eq(emergencyContacts.contactUserId, userId),
          ),
          eq(emergencyContacts.status, 'accepted'),
        ),
      );

    // Get the triggering user's info for the alert message
    const [alertUser] = await this.db
      .select({ firstName: users.firstName, lastName: users.lastName, email: users.email, phone: users.phone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const userName = alertUser ? `${alertUser.firstName} ${alertUser.lastName}` : 'A TheWileyfox user';

    const locationText = dto.locationAddress
      ? dto.locationAddress
      : dto.lat && dto.lng
        ? `${dto.lat}, ${dto.lng}`
        : 'unknown location';

    const alertMessage = dto.message
      ? `"${dto.message}" — Location: ${locationText}`
      : `Location: ${locationText}`;

    // Notify all accepted emergency contacts simultaneously
    const contactUserIds = contactRows.map((r) =>
      r.requesterUserId === userId ? r.contactUserId : r.requesterUserId,
    );

    if (contactUserIds.length === 0) {
      this.logger.warn(`SOS triggered by ${userId} but no accepted contacts found`);
    }

    await Promise.allSettled(
      contactUserIds.map((contactId) =>
        this.notifyContact(contactId, userId, userName, alertMessage, alert.id),
      ),
    );

    // Notify family group members (users who share a family group with the SOS sender)
    let familyNotifiedCount = 0;
    try {
      const userFamilies = await this.db
        .select({ familyId: familyMembers.familyId })
        .from(familyMembers)
        .where(eq(familyMembers.userId, userId));

      if (userFamilies.length > 0) {
        const familyIds = userFamilies.map((f) => f.familyId);
        const otherMembers = await this.db
          .select({ userId: familyMembers.userId })
          .from(familyMembers)
          .innerJoin(familyGroups, eq(familyGroups.id, familyMembers.familyId))
          .where(
            and(
              inArray(familyMembers.familyId, familyIds),
              ne(familyMembers.userId, userId),
              contactUserIds.length > 0 ? notInArray(familyMembers.userId, contactUserIds) : undefined,
            ),
          );

        for (const member of otherMembers) {
          void this.notificationsService.sendPush(
            member.userId,
            {
              title: `SOS from ${userName}`,
              body: alertMessage,
              data: { type: 'sos_alert', sosAlertId: alert.id, alertUserId: userId },
            },
            { priority: 'critical' },
          );
          const [memberUser] = await this.db
            .select({ email: users.email, notificationPreferences: users.notificationPreferences })
            .from(users)
            .where(eq(users.id, member.userId))
            .limit(1);
          const prefs = (memberUser?.notificationPreferences || {}) as { email?: boolean };
          if (memberUser?.email && prefs.email !== false) {
            void this.notificationsService.sendAuthEmail(
              memberUser.email,
              member.userId,
              `SOS from ${userName}`,
              `${userName} has triggered an SOS alert.\n\n${alertMessage}\n\nOpen TheWileyfox immediately.`,
            );
          }
          familyNotifiedCount++;
        }
      }
    } catch (err) {
      this.logger.warn(`Family SOS broadcast failed: ${(err as Error).message}`);
    }

    // Nearby users broadcast via Haversine (2 km radius)
    let nearbyNotifiedCount = 0;
    if (dto.lat && dto.lng) {
      try {
        const nearbyUsers = await this.db.execute(sql`
          SELECT user_id FROM user_locations
          WHERE (6371000 * acos(
            LEAST(1, cos(radians(${dto.lat})) * cos(radians(CAST(lat AS float))) *
            cos(radians(CAST(lng AS float)) - radians(${dto.lng})) +
            sin(radians(${dto.lat})) * sin(radians(CAST(lat AS float))))
          )) < 2000
          AND user_id != ${userId}
        `);

        for (const row of Array.from(nearbyUsers)) {
          const nearbyUserId = (row as any).user_id as string;
          void this.notificationsService.sendPush(
            nearbyUserId,
            {
              title: 'Emergency alert nearby',
              body: 'Someone near you has triggered an emergency SOS.',
              data: { type: 'nearby_sos', sosAlertId: alert.id },
            },
            { priority: 'normal' },
          );
          nearbyNotifiedCount++;
        }
      } catch (err) {
        this.logger.warn(`Nearby SOS broadcast failed: ${(err as Error).message}`);
      }
    }

    // Auto-create a safety_alert pin at SOS location (expires 1 hour)
    if (dto.lat && dto.lng) {
      try {
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
        await this.db.insert(pins).values({
          userId,
          type: 'safety_alert',
          status: 'active',
          title: `SOS — ${userName}`,
          description: dto.message ?? `Emergency SOS triggered at ${locationText}`,
          lat: String(dto.lat),
          lng: String(dto.lng),
          expiresAt,
        });
      } catch (err) {
        this.logger.warn(`SOS auto-pin creation failed: ${(err as Error).message}`);
      }
    }

    const totalNotified = contactUserIds.length + familyNotifiedCount + nearbyNotifiedCount;
    this.logger.log(
      `SOS alert ${alert.id} triggered by ${userId}: ${contactUserIds.length} contacts, ${familyNotifiedCount} family, ${nearbyNotifiedCount} nearby`,
    );
    return { id: alert.id, notifiedCount: totalNotified, contactCount: contactUserIds.length, familyCount: familyNotifiedCount, nearbyCount: nearbyNotifiedCount };
  }

  async acknowledgeSos(alertId: string, userId: string) {
    // Only the SOS user themselves or their contacts can acknowledge
    const [alert] = await this.db
      .select()
      .from(sosAlerts)
      .where(eq(sosAlerts.id, alertId))
      .limit(1);

    if (!alert) {
      throw new NotFoundException('SOS alert not found');
    }

    if (alert.userId !== userId) {
      // Check they are an accepted contact
      const [contact] = await this.db
        .select({ id: emergencyContacts.id })
        .from(emergencyContacts)
        .where(
          and(
            or(
              and(
                eq(emergencyContacts.userId, alert.userId),
                eq(emergencyContacts.contactUserId, userId),
              ),
              and(
                eq(emergencyContacts.userId, userId),
                eq(emergencyContacts.contactUserId, alert.userId),
              ),
            ),
            eq(emergencyContacts.status, 'accepted'),
          ),
        )
        .limit(1);

      if (!contact) {
        // Also allow shared family group members to acknowledge
        const alertFamilies = await this.db
          .select({ familyId: familyMembers.familyId })
          .from(familyMembers)
          .where(eq(familyMembers.userId, alert.userId));
        const familyIds = alertFamilies.map((f) => f.familyId);
        let sharedFamilyMember = false;
        if (familyIds.length > 0) {
          const [famMember] = await this.db
            .select({ id: familyMembers.id })
            .from(familyMembers)
            .where(
              and(
                inArray(familyMembers.familyId, familyIds),
                eq(familyMembers.userId, userId),
              ),
            )
            .limit(1);
          sharedFamilyMember = Boolean(famMember);
        }
        if (!sharedFamilyMember) {
          throw new ForbiddenException('Not authorized to acknowledge this SOS alert');
        }
      }
    }

    const [updated] = await this.db
      .update(sosAlerts)
      .set({ isAcknowledged: true, acknowledgedAt: new Date() })
      .where(eq(sosAlerts.id, alertId))
      .returning();

    return updated;
  }

  async listSosAlerts(userId: string) {
    return this.db
      .select()
      .from(sosAlerts)
      .where(eq(sosAlerts.userId, userId))
      .orderBy(sosAlerts.createdAt);
  }

  async getActiveSosNear(lat: number, lng: number, radiusMetres = 2000, viewerUserId?: string) {
    const distanceExpr = sql`(6371000 * acos(
      GREATEST(-1, LEAST(1, cos(radians(${lat})) * cos(radians(CAST(sa.lat AS float))) *
      cos(radians(CAST(sa.lng AS float)) - radians(${lng})) +
      sin(radians(${lat})) * sin(radians(CAST(sa.lat AS float)))))
    ))`;

    const visibilityClause = viewerUserId
      ? sql`(
          ${distanceExpr} <= ${radiusMetres}
          OR sa.user_id = ${viewerUserId}
          OR EXISTS (
            SELECT 1 FROM emergency_contacts ec
            WHERE ec.status = 'accepted'
              AND (
                (ec.user_id = ${viewerUserId} AND ec.contact_user_id = sa.user_id)
                OR (ec.contact_user_id = ${viewerUserId} AND ec.user_id = sa.user_id)
              )
          )
          OR EXISTS (
            SELECT 1 FROM family_members fm1
            INNER JOIN family_members fm2 ON fm1.family_id = fm2.family_id
            WHERE fm1.user_id = ${viewerUserId}
              AND fm2.user_id = sa.user_id
          )
        )`
      : sql`${distanceExpr} <= ${radiusMetres}`;

    const results = await this.db.execute(sql`
      SELECT
        sa.id,
        sa.user_id AS "userId",
        sa.lat,
        sa.lng,
        sa.location_address AS "locationAddress",
        sa.message,
        sa.is_acknowledged AS "isAcknowledged",
        sa.created_at AS "createdAt",
        NULLIF(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), '') AS "senderName",
        ${distanceExpr} AS "distanceMetres"
      FROM sos_alerts sa
      LEFT JOIN users u ON u.id = sa.user_id
      WHERE sa.is_acknowledged = false
        AND sa.created_at >= NOW() - INTERVAL '24 hours'
        AND sa.lat IS NOT NULL
        AND sa.lng IS NOT NULL
        AND ${visibilityClause}
      ORDER BY sa.created_at DESC
    `);

    return Array.from(results);
  }

  // ─── Private helpers ─────────────────────────────────────────────────

  private async notifyContact(
    contactId: string,
    alertUserId: string,
    userName: string,
    alertMessage: string,
    sosAlertId: string,
  ): Promise<void> {
    const [contact] = await this.db
      .select({
        id: users.id,
        email: users.email,
        phone: users.phone,
        notificationPreferences: users.notificationPreferences,
      })
      .from(users)
      .where(eq(users.id, contactId))
      .limit(1);

    if (!contact) return;

    const prefs = (contact.notificationPreferences || {}) as {
      email?: boolean;
      sms?: boolean;
      push?: boolean;
    };

    const title = `SOS Alert from ${userName}`;
    const body = alertMessage;

    // Push — critical priority bypasses quiet hours and preference checks
    await this.notificationsService.sendPush(
      contactId,
      { title, body, data: { type: 'sos_alert', sosAlertId, alertUserId } },
      { priority: 'critical' },
    );

    // Email if preference set
    if (prefs.email !== false && contact.email) {
      await this.notificationsService.sendAuthEmail(
        contact.email,
        contactId,
        title,
        `${userName} has triggered an SOS alert.\n\n${alertMessage}\n\nOpen the TheWileyfox app immediately.`,
      );
    }

    // SMS if preference set
    if (prefs.sms && contact.phone) {
      await this.notificationsService.sendSmsRaw(
        contact.phone,
        `SOS from ${userName}: ${alertMessage}. Open TheWileyfox now.`,
      );
    }
  }
}
