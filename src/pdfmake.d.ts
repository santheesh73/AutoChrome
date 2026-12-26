declare module 'pdfmake/build/pdfmake' {
  const pdf: {
    addVirtualFileSystem(fonts: Record<string, string>): void
    createPdf(document: { content: object[] }): { getBlob(): Promise<Blob> }
  }
  export default pdf
}
declare module 'pdfmake/build/vfs_fonts' {
  const fonts: Record<string, string>
  export default fonts
}
