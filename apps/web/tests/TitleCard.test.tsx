import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TitleCard } from '../src/components/TitleCard';

describe('TitleCard', () => {
  it('renders title metadata, plan badge, and progress bar', () => {
    render(
      <TitleCard
        progressPct={45}
        title={{
          id: 't1',
          slug: 'orbital-horizon',
          title: 'Orbital Horizon',
          synopsis: 'Space mission thriller.',
          content_type: 'movie',
          release_year: 2026,
          duration_seconds: 6720,
          maturity_rating: 'PG-13',
          required_plan_code: 'premium',
          status: 'published',
          featured: true,
        }}
      />,
    );

    expect(screen.getByText('Orbital Horizon')).toBeInTheDocument();
    expect(screen.getByText('Premium 4K')).toBeInTheDocument();
    expect(screen.getByText('PG-13')).toBeInTheDocument();
    expect(screen.getByText('2026')).toBeInTheDocument();
  });
});
