import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SelfieVerificationFlow } from '@/features/verification/SelfieVerificationFlow';

vi.mock('@/app/providers/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'user-1', is_verified: false, verification_level: 'none' },
    refreshProfile: vi.fn(),
  }),
}));

vi.mock('@/components/common/Toast', () => ({
  useToast: () => ({ notify: vi.fn() }),
}));

vi.mock('@/services/verificationService', () => ({
  verificationService: {
    getStatus: vi.fn().mockResolvedValue({
      status: 'NOT_STARTED',
      session: null,
      result: null,
      maxRetries: 5,
    }),
  },
}));

describe('SelfieVerificationFlow', () => {
  it('renders verification status, privacy notice, and requires consent before starting', async () => {
    render(<SelfieVerificationFlow />);
    expect(await screen.findByText(/How Selfie Verification Works/i)).toBeInTheDocument();
    expect(screen.getByText(/Biometric Privacy:/i)).toBeInTheDocument();
    const startBtn = screen.getByRole('button', { name: /Start Selfie Verification/i });
    expect(startBtn).toBeDisabled();
  });
});
