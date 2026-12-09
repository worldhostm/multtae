import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@multtae/ui', '@multtae/api-client', '@multtae/shared'],
};

export default config;
