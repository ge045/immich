// frameviews (ginfra#193): partner write access, switched on by IMMICH_PARTNER_WRITE=true
import { BadRequestException } from '@nestjs/common';
import { AssetStatus, AssetVisibility } from 'src/enum.js';
import { AssetService } from 'src/services/asset.service.js';
import { authStub } from 'test/fixtures/auth.stub.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe('AssetService partner write', () => {
  let sut: AssetService;
  let mocks: ServiceMocks;

  const ids = ['asset-1', 'asset-2'];

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AssetService));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const asPartner = () => {
    mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set());
    mocks.access.asset.checkPartnerAccess.mockImplementation((_userId, assetIds) => Promise.resolve(assetIds));
  };

  describe('switched off (upstream behaviour)', () => {
    it('does not let a partner trash', async () => {
      asPartner();
      await expect(sut.deleteAll(authStub.user1, { ids, force: false })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.access.asset.checkPartnerAccess).not.toHaveBeenCalled();
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
    });

    it('does not let a partner update', async () => {
      asPartner();
      await expect(sut.updateAll(authStub.user1, { ids, rating: 3 })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('switched on', () => {
    beforeEach(() => {
      vi.stubEnv('IMMICH_PARTNER_WRITE', 'true');
    });

    it('lets a partner trash', async () => {
      asPartner();
      await sut.deleteAll(authStub.user1, { ids, force: false });
      expect(mocks.access.asset.checkPartnerAccess).toHaveBeenCalledWith(authStub.user1.user.id, new Set(ids));
      expect(mocks.asset.updateAll).toHaveBeenCalledWith(ids, {
        deletedAt: expect.any(Date),
        status: AssetStatus.Trashed,
      });
    });

    it('lets a partner rate', async () => {
      asPartner();
      await expect(sut.updateAll(authStub.user1, { ids, rating: 3 })).resolves.toBeUndefined();
    });

    it('keeps permanent delete owner-only', async () => {
      asPartner();
      await expect(sut.deleteAll(authStub.user1, { ids, force: true })).rejects.toThrow(
        'Only the owner may delete permanently',
      );
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
    });

    it('keeps favorite owner-only', async () => {
      asPartner();
      await expect(sut.update(authStub.user1, ids[0], { isFavorite: true })).rejects.toThrow('Only the owner may');
      expect(mocks.asset.update).not.toHaveBeenCalled();
    });

    it('keeps visibility owner-only', async () => {
      asPartner();
      await expect(sut.updateAll(authStub.user1, { ids, visibility: AssetVisibility.Archive })).rejects.toThrow(
        'Only the owner may',
      );
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
    });

    it('still refuses a user the assets are not shared with', async () => {
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set());
      mocks.access.asset.checkPartnerAccess.mockResolvedValue(new Set());
      await expect(sut.deleteAll(authStub.user1, { ids, force: false })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets the owner do everything', async () => {
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set(ids));
      await sut.deleteAll(authStub.user1, { ids, force: true });
      expect(mocks.event.emit).toHaveBeenCalledWith('AssetDeleteAll', {
        assetIds: ids,
        userId: authStub.user1.user.id,
      });
    });
  });
});
