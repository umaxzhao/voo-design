import { describe, expect, it } from 'vitest';
import { detectDesignFormat } from '../../../src/canvas/agent/html_pipeline/generate_html.js';

const card = { width: 360, height: 460 };

describe('detectDesignFormat card versus mobile', () => {
  it('keeps explicit standalone English cards at 360x460 as cards', () => {
    expect(detectDesignFormat('Music player card with album art and controls', card)).toBe('card');
    expect(detectDesignFormat('Login card with email and password', card)).toBe('card');
    expect(detectDesignFormat('Pricing card for the pro plan', card)).toBe('card');
    expect(detectDesignFormat('Product card widget', card)).toBe('card');
  });

  it('keeps explicit standalone Chinese cards at 360x460 as cards', () => {
    expect(detectDesignFormat('音乐播放器卡片', card)).toBe('card');
    expect(detectDesignFormat('登录表单卡片', card)).toBe('card');
    expect(detectDesignFormat('定价卡片', card)).toBe('card');
    expect(detectDesignFormat('商品小组件', card)).toBe('card');
  });

  it('keeps phone screens containing cards as mobile', () => {
    const phone = { width: 390, height: 844 };
    expect(detectDesignFormat('Mobile app home screen with product cards', phone)).toBe('mobile');
    expect(detectDesignFormat('iPhone screen showing a profile card', phone)).toBe('mobile');
    expect(detectDesignFormat('Android app UI with a music player card', phone)).toBe('mobile');
    expect(detectDesignFormat('手机端商品卡片列表', card)).toBe('mobile');
    expect(detectDesignFormat('做一个手机端登录页', phone)).toBe('mobile');
  });

  it('handles ambiguous widths without changing phone-shaped frames', () => {
    expect(detectDesignFormat('profile card', { width: 460, height: 460 })).toBe('card');
    expect(detectDesignFormat('profile card', { width: 461, height: 460 })).toBe('card');
    expect(detectDesignFormat('profile card', { width: 640, height: 720 })).toBe('card');
    expect(detectDesignFormat('profile card', { width: 641, height: 720 })).toBe('website');
    expect(detectDesignFormat('profile card', { width: 360, height: 900 })).toBe('mobile');
    expect(detectDesignFormat('something small', { width: 400, height: 500 })).toBe('mobile');
    expect(detectDesignFormat('something small', { width: 500, height: 500 })).toBe('card');
  });

  it('preserves the other formats', () => {
    expect(detectDesignFormat('Concert poster', { width: 1080, height: 1080 })).toBe('poster');
    expect(detectDesignFormat('Analytics dashboard', { width: 1440, height: 960 })).toBe('dashboard');
    expect(detectDesignFormat('Keynote slide cover', { width: 1440, height: 810 })).toBe('slide');
    expect(detectDesignFormat('Brand VI board', { width: 1440, height: 1080 })).toBe('brandBoard');
    expect(detectDesignFormat('Marketing website for a coffee brand', { width: 1440, height: 2400 })).toBe('website');
    expect(detectDesignFormat('')).toBe('website');
  });
});
