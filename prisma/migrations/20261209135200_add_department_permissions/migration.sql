-- AlterTable
ALTER TABLE "department" ADD COLUMN "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];
