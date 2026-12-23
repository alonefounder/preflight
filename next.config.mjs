/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  basePath: '/preflight',
  trailingSlash: true,
  images: { unoptimized: true },
};
export default nextConfig;
