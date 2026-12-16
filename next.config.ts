import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  output: 'standalone',
  // O react-pdf (pré-visualização de PDF do CadMicro) e o pdfjs-dist são ESM
  transpilePackages: ['react-pdf', 'pdfjs-dist'],
  experimental: {
    // O middleware casa /api (RBAC) e o Next guarda o corpo da requisição em
    // memória até este limite (padrão 10MB). A importação de inscrições aceita
    // planilha de até 10MB em multipart; a folga evita corpo truncado.
    proxyClientMaxBodySize: '12mb',
  },
}

export default nextConfig
